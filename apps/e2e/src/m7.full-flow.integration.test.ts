import 'reflect-metadata';

import { createServer, type Server } from 'node:http';

import type { DatabaseClient } from '@accesspulse/db';
import {
  SCAN_QUEUE_NAME,
  SCAN_QUEUE_POLICY,
  scanJobSchema,
  type ScanJob,
} from '@accesspulse/shared';
import {
  isSameOrigin,
  type BrowserNetworkSecurityPolicy,
  type ValidatedDestination,
} from '@accesspulse/shared/network-security';
import { S3ArtifactStorage } from '@accesspulse/storage';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Queue, Worker } from 'bullmq';
import { chromium, type Browser } from 'playwright';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../../api/src/app.module.js';
import { configureApplication } from '../../api/src/application.js';
import { appEnvironmentSchema } from '../../api/src/config.js';
import { DatabaseService } from '../../api/src/database/database.service.js';
import { ScanDestinationService } from '../../api/src/scans/scan-destination.service.js';
import { ArtifactWriter } from '../../worker/src/artifact-writer.js';
import { ScanProcessor } from '../../worker/src/scan-processor.js';
import { PlaywrightSinglePageScanner } from '../../worker/src/single-page-scanner.js';

const enabled = process.env.RUN_M7_FULL_E2E === 'true';
const WEB_ORIGIN = 'http://localhost:3000';
const API_ORIGIN = 'http://localhost:4000';
const PASSWORD = 'M7 fixture password!';
const runId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const emailA = `m7-full-a-${runId}@example.test`;
const emailB = `m7-full-b-${runId}@example.test`;

class AcceptedFixtureDestination {
  validate(): Promise<void> {
    return Promise.resolve();
  }
}

class ExplicitLocalFixturePolicy implements BrowserNetworkSecurityPolicy {
  constructor(private readonly origin: string) {}

  validateInitialNavigation(input: string): Promise<ValidatedDestination> {
    return this.validate(input);
  }
  validateDocumentNavigation(input: string): Promise<ValidatedDestination> {
    return this.validate(input);
  }
  validateSubresource(input: string): Promise<ValidatedDestination> {
    return this.validate(input);
  }
  normalizeDiscoveredUrl(input: string): string {
    const resolved = new URL(input, this.origin).href;
    if (!isSameOrigin(this.origin, resolved)) throw new Error('fixture origin denied');
    return resolved;
  }
  private validate(input: string): Promise<ValidatedDestination> {
    if (!isSameOrigin(this.origin, input))
      return Promise.reject(new Error('fixture origin denied'));
    return Promise.resolve({
      url: new URL(input).href,
      addresses: [{ address: '127.0.0.1', family: 4 }],
    });
  }
}

const redisConnection = () => {
  const url = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
  return { host: url.hostname, port: Number(url.port || 6379) };
};

describe.skipIf(!enabled)(
  'M7 continuous API to UI private evidence flow',
  { timeout: 90_000 },
  () => {
    let app: INestApplication;
    let database: DatabaseClient;
    let fixtureServer: Server;
    let fixtureOrigin: string;
    let queueWorker: Worker<ScanJob>;
    let queue: Queue<ScanJob>;
    let browser: Browser;
    let organizationAId: string;
    let organizationBId: string;
    let siteId: string;
    let artifactObjectKey: string | undefined;
    const workerErrors: Array<Record<string, string | number | null>> = [];
    const storage = new S3ArtifactStorage({
      endpoint: process.env.S3_ENDPOINT ?? 'http://localhost:9000',
      region: process.env.S3_REGION ?? 'us-east-1',
      bucket: process.env.S3_BUCKET ?? 'accesspulse-local',
      accessKeyId: process.env.S3_ACCESS_KEY_ID ?? 'accesspulse_minio_local',
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? 'accesspulse_minio_local_only',
      forcePathStyle: true,
    });

    beforeAll(async () => {
      process.env.NODE_ENV = 'test';
      process.env.AUTH_REQUIRE_EMAIL_VERIFICATION = 'false';
      process.env.WEB_ORIGIN = WEB_ORIGIN;
      process.env.DATABASE_URL ??=
        'postgresql://accesspulse:accesspulse_local_only@localhost:5432/accesspulse?schema=public';
      process.env.REDIS_URL ??= 'redis://localhost:6379';
      process.env.S3_ENDPOINT ??= 'http://localhost:9000';
      process.env.S3_BUCKET ??= 'accesspulse-local';
      process.env.S3_ACCESS_KEY_ID ??= 'accesspulse_minio_local';
      process.env.S3_SECRET_ACCESS_KEY ??= 'accesspulse_minio_local_only';

      fixtureServer = createServer((_request, response) => {
        response
          .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
          .end(
            '<!doctype html><html lang="en"><head><title>M7 full flow</title></head><body><main><h1>Fixture</h1><img id="hero"></main></body></html>',
          );
      });
      await new Promise<void>((resolve) => fixtureServer.listen(0, '127.0.0.1', resolve));
      fixtureOrigin = `http://fixture.accesspulse.test:${(fixtureServer.address() as { port: number }).port}`;

      const testingModule = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(ScanDestinationService)
        .useClass(AcceptedFixtureDestination)
        .compile();
      app = testingModule.createNestApplication();
      configureApplication(app, appEnvironmentSchema.parse(process.env));
      await app.listen(4000);
      database = app.get(DatabaseService).client;

      const writer = new ArtifactWriter(database, storage, {
        maximumBytes: 1_500_000,
        organizationQuotaBytes: 50_000_000,
        retentionDays: 30,
      });
      const processor = new ScanProcessor(
        database,
        { validate: () => Promise.resolve() },
        60_000,
        { info: () => undefined, error: (fields) => workerErrors.push(fields) },
        new PlaywrightSinglePageScanner({
          create: (origin) => new ExplicitLocalFixturePolicy(origin),
        }),
        writer,
      );
      queueWorker = new Worker<ScanJob>(
        SCAN_QUEUE_NAME,
        async (job) =>
          processor.process(
            scanJobSchema.parse(job.data),
            job.id ?? 'missing-job-id',
            job.attemptsMade,
          ),
        {
          connection: redisConnection(),
          lockDuration: SCAN_QUEUE_POLICY.workerLockDurationMs,
          maxStalledCount: SCAN_QUEUE_POLICY.workerMaxStalledCount,
        },
      );
      queue = new Queue<ScanJob>(SCAN_QUEUE_NAME, { connection: redisConnection() });
      await queueWorker.waitUntilReady();
      browser = await chromium.launch({ headless: true });
    }, 60_000);

    afterAll(async () => {
      await browser?.close();
      await queueWorker?.close();
      if (artifactObjectKey) await storage.deleteObject(artifactObjectKey).catch(() => undefined);
      if (organizationAId || organizationBId) {
        await database.organization
          .deleteMany({ where: { id: { in: [organizationAId, organizationBId].filter(Boolean) } } })
          .catch(() => undefined);
      }
      await database.user
        .deleteMany({ where: { email: { in: [emailA, emailB] } } })
        .catch(() => undefined);
      await queue?.obliterate({ force: true }).catch(() => undefined);
      await queue?.close();
      await app?.close();
      await new Promise<void>((resolve) => fixtureServer?.close(() => resolve()));
    }, 60_000);

    it('connects API enqueue, Redis worker, Playwright/axe, MinIO metadata/access, and UI', async () => {
      const agentA = request.agent(API_ORIGIN);
      const agentB = request.agent(API_ORIGIN);
      expect(
        (
          await agentA
            .post('/v1/auth/signup')
            .set('Origin', WEB_ORIGIN)
            .send({ email: emailA, password: PASSWORD })
        ).status,
      ).toBe(201);
      expect(
        (
          await agentB
            .post('/v1/auth/signup')
            .set('Origin', WEB_ORIGIN)
            .send({ email: emailB, password: PASSWORD })
        ).status,
      ).toBe(201);
      organizationAId = (
        await agentA
          .post('/v1/organizations')
          .set('Origin', WEB_ORIGIN)
          .send({ name: 'M7 Full Flow A' })
      ).body.id as string;
      organizationBId = (
        await agentB
          .post('/v1/organizations')
          .set('Origin', WEB_ORIGIN)
          .send({ name: 'M7 Full Flow B' })
      ).body.id as string;
      const siteResponse = await agentA
        .post('/v1/sites')
        .set('Origin', WEB_ORIGIN)
        .send({ name: 'M7 Full Flow Site', url: fixtureOrigin });
      expect(siteResponse.status).toBe(201);
      siteId = siteResponse.body.id as string;
      await database.site.update({
        where: { id: siteId },
        data: {
          status: 'active',
          verifiedAt: new Date(),
          verificationExpiresAt: new Date(Date.now() + 86_400_000),
        },
      });

      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto(process.env.ACCESSPULSE_WEB_URL ?? WEB_ORIGIN);
      await page.getByLabel('Email').fill(emailA);
      await page.getByLabel('Password').fill(PASSWORD);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await page.getByLabel('Organization', { exact: true }).selectOption(organizationAId);
      await page.getByRole('heading', { name: 'M7 Full Flow A' }).waitFor();
      await page.getByRole('button', { name: /M7 Full Flow Site/u }).click();
      await page.getByRole('button', { name: 'Run scan' }).click();

      let scan = await database.scan.findFirst({
        where: { siteId },
        orderBy: { createdAt: 'desc' },
      });
      for (
        let attempt = 0;
        attempt < 120 && !['completed', 'partial', 'failed'].includes(scan?.status ?? '');
        attempt += 1
      ) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        scan = await database.scan.findFirst({ where: { siteId }, orderBy: { createdAt: 'desc' } });
      }
      expect(scan?.status).toBe('completed');
      let artifact = await database.evidenceArtifact.findFirst({
        where: { organizationId: organizationAId, scanId: scan!.id, status: 'available' },
      });
      for (let attempt = 0; attempt < 40 && !artifact; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        artifact = await database.evidenceArtifact.findFirst({
          where: { organizationId: organizationAId, scanId: scan!.id, status: 'available' },
        });
      }
      expect(artifact, JSON.stringify(workerErrors)).not.toBeNull();
      artifactObjectKey = artifact!.objectKey;
      expect(
        await database.accessibilityIssue.findFirst({ where: { siteId, axeRuleId: 'image-alt' } }),
      ).not.toBeNull();

      expect((await agentB.get(`/v1/artifacts/${artifact!.id}/access`)).status).toBe(404);
      const authorized = await agentA.get(`/v1/artifacts/${artifact!.id}/access`);
      expect(authorized.status).toBe(200);
      expect(authorized.body.objectKey).toBeUndefined();
      expect((await fetch(authorized.body.accessUrl as string)).status).toBe(200);

      await page.reload();
      await page.getByRole('button', { name: /M7 Full Flow Site/u }).click();
      await page.getByRole('button', { name: 'View scan details' }).click();
      const evidenceButton = page.getByRole('button', { name: 'Open screenshot evidence for /' });
      await evidenceButton.waitFor();
      const popupPromise = context.waitForEvent('page');
      await evidenceButton.click();
      const evidencePage = await popupPromise;
      await evidencePage.waitForLoadState('load');
      expect(await evidencePage.locator('img').count()).toBeGreaterThan(0);
      await context.close();
    });
  },
);
