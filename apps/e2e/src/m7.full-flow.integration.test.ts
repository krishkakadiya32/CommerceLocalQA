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
import { ScanQueueService, scanQueueJobId } from '../../api/src/scans/scan-queue.service.js';
import { ScanQueueReconciler } from '../../api/src/scans/scan-queue-reconciler.service.js';
import { SAFE_PUBLIC_HTTP_CLIENT } from '../../api/src/sites/verification.service.js';
import { ArtifactWriter } from '../../worker/src/artifact-writer.js';
import { ScanProcessor } from '../../worker/src/scan-processor.js';
import { PlaywrightSinglePageScanner } from '../../worker/src/single-page-scanner.js';

const enabled = process.env.RUN_M7_FULL_E2E === 'true';
const WEB_ORIGIN = 'http://localhost:3000';
const API_ORIGIN = 'http://localhost:4000';
const PASSWORD = 'M7 fixture password!';
const runId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const fixtureQueueName = `${SCAN_QUEUE_NAME}-e2e-${runId}`;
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
    let verificationTag = '';
    let imageFixed = false;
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
            `<!doctype html><html lang="en"><head><title>M7 full flow</title>${verificationTag}</head><body><main><h1>Fixture</h1><img id="hero"${imageFixed ? ' alt=""' : ''}></main></body></html>`,
          );
      });
      await new Promise<void>((resolve) => fixtureServer.listen(0, '127.0.0.1', resolve));
      fixtureOrigin = `http://fixture.accesspulse.test:${(fixtureServer.address() as { port: number }).port}`;

      queue = new Queue<ScanJob>(fixtureQueueName, { connection: redisConnection() });
      const testingModule = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(ScanDestinationService)
        .useClass(AcceptedFixtureDestination)
        .overrideProvider(ScanQueueService)
        .useValue({
          enqueue: (payload: ScanJob) =>
            queue.add('orchestrate-scan', payload, { jobId: scanQueueJobId(payload.scanId) }),
        })
        // This suite must never claim or reconcile another workspace's queued work.
        .overrideProvider(ScanQueueReconciler)
        .useValue({})
        .overrideProvider(SAFE_PUBLIC_HTTP_CLIENT)
        .useValue({
          get: async (url: string) => {
            if (url !== fixtureOrigin) throw new Error('fixture origin denied');
            const response = await fetch(
              `http://127.0.0.1:${(fixtureServer.address() as { port: number }).port}`,
              { signal: AbortSignal.timeout(8000) },
            );
            return {
              statusCode: response.status,
              headers: { 'content-type': 'text/html' },
              body: Buffer.from(await response.arrayBuffer()),
              finalUrl: fixtureOrigin,
            };
          },
        })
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
        fixtureQueueName,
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
      await queueWorker.waitUntilReady();
      browser = await chromium.launch({ headless: true });
    }, 60_000);

    afterAll(async () => {
      await browser?.close();
      await queueWorker?.close();
      if (artifactObjectKey) await storage.deleteObject(artifactObjectKey).catch(() => undefined);
      if (organizationAId) {
        const artifacts = await database.evidenceArtifact.findMany({
          where: { organizationId: organizationAId },
          select: { objectKey: true },
        });
        for (const artifact of artifacts) await storage.deleteObject(artifact.objectKey);
      }
      if (organizationAId || organizationBId) {
        await database.organization
          .deleteMany({ where: { id: { in: [organizationAId, organizationBId].filter(Boolean) } } })
          .catch(() => undefined);
      }
      await database.user
        .deleteMany({ where: { email: { in: [emailA, emailB] } } })
        .catch(() => undefined);
      // Only this run's isolated queue; never the application's shared queue.
      await queue?.obliterate().catch(() => undefined);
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

      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto(`${process.env.ACCESSPULSE_WEB_URL ?? WEB_ORIGIN}/signin`);
      await page.getByLabel('Email').fill(emailA);
      await page.getByLabel('Password').fill(PASSWORD);
      await page
        .getByLabel('Sign in to your workspace')
        .getByRole('button', { name: 'Sign in' })
        .click();
      await page.getByLabel('Current organization', { exact: true }).selectOption(organizationAId);
      await page.getByRole('heading', { name: 'M7 Full Flow A' }).waitFor();
      await page.goto(`${WEB_ORIGIN}/app#sites`);
      expect(await page.locator('.site-detail').count()).toBe(0);
      await page.getByRole('button', { name: /M7 Full Flow Site/u }).click();
      await page.getByRole('button', { name: 'Get verification tag', exact: true }).click();
      verificationTag = await page.locator('.meta-instructions > code').innerText();
      await page.getByRole('button', { name: 'Check that it is live', exact: true }).click();
      await page.getByRole('link', { name: 'Scan this website', exact: true }).waitFor();
      expect((await database.site.findUnique({ where: { id: siteId } }))?.status).toBe('active');
      await page.goto(`${WEB_ORIGIN}/app#scans`);
      await page.getByRole('button', { name: 'Scan this website' }).click();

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
      await page.getByRole('heading', { name: 'M7 Full Flow Site', exact: true }).waitFor();
      await page.getByRole('button', { name: 'View scan details' }).click();
      expect(
        await page
          .getByText('An image needs a text alternative', { exact: true })
          .first()
          .isVisible(),
      ).toBe(true);
      expect(await page.getByText('image-alt', { exact: true }).isVisible()).toBe(false);
      const evidenceButton = page.getByRole('button', { name: 'Open screenshot evidence for /' });
      await evidenceButton.waitFor();
      const popupPromise = context.waitForEvent('page');
      await evidenceButton.click();
      const evidencePage = await popupPromise;
      await evidencePage.locator('img').waitFor();
      expect(await evidencePage.locator('img').count()).toBeGreaterThan(0);
      expect(await page.locator('.form-error').allTextContents()).toEqual([]);

      await page.goto(`${WEB_ORIGIN}/app#evidence`);
      const reportForm = page.getByRole('form', { name: 'Client report settings' });
      await reportForm.getByLabel('Prepared by').fill('AccessPulse Studio');
      await reportForm.getByLabel('Client name').fill('Demo client — sample only');
      await reportForm
        .getByLabel('Client notes (optional)')
        .fill('Demonstration using a local test website. This is not a real client audit.');
      await reportForm.getByRole('button', { name: 'Build client report' }).click();
      const reportPopup = context.waitForEvent('page');
      await page.getByRole('button', { name: 'Preview / Save as PDF' }).click();
      const reportPage = await reportPopup;
      await reportPage.getByRole('heading', { name: 'Accessibility action plan.' }).waitFor();
      await expect
        .poll(() => reportPage.getByRole('button', { name: 'Print / Save as PDF' }).isEnabled())
        .toBe(true);
      expect(await reportPage.locator('img').first().getAttribute('src')).toMatch(
        /^data:image\/png;base64,/,
      );
      expect(await reportPage.locator('body').innerText()).toContain('How to fix it');
      const reportHtml = await reportPage.content();
      expect(reportHtml).not.toContain('X-Amz-Signature');
      expect(reportHtml).not.toContain('artifacts/');
      await reportPage.pdf({
        path: 'test-results/accesspulse-client-action-plan.pdf',
        format: 'A4',
        printBackground: true,
      });
      await reportPage.setViewportSize({ width: 390, height: 844 });
      expect(
        await reportPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      await reportPage.screenshot({
        path: 'test-results/accesspulse-client-action-plan-mobile.png',
        fullPage: true,
      });
      await reportPage.close();

      await page.goto(`${WEB_ORIGIN}/app#issues`);
      await page.getByRole('button', { name: 'View problem and fix' }).first().click();
      await page
        .getByRole('heading', { name: 'An image needs a text alternative', exact: true })
        .waitFor();
      const issueDetail = page.getByRole('region', { name: 'An image needs a text alternative' });
      expect(await issueDetail.getByText('How to fix', { exact: true }).isVisible()).toBe(true);
      expect(
        await issueDetail
          .getByRole('button', { name: 'Open screenshot evidence for /', exact: true })
          .isVisible(),
      ).toBe(true);
      for (const width of [1440, 1024, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        await page.screenshot({
          path: `test-results/accesspulse-issues-${width}.png`,
          fullPage: true,
        });
        expect(
          await page.evaluate(() =>
            document.documentElement.scrollWidth <= window.innerWidth
              ? []
              : Array.from(document.querySelectorAll('body *'))
                  .filter((element) => {
                    const bounds = element.getBoundingClientRect();
                    return (
                      bounds.width > 0 &&
                      bounds.right > window.innerWidth + 1 &&
                      getComputedStyle(element).position !== 'absolute'
                    );
                  })
                  .slice(0, 12)
                  .map((element) => ({
                    tag: element.tagName,
                    className: element.className,
                    width: element.getBoundingClientRect().width,
                  })),
          ),
          `Overflow at ${width}px`,
        ).toEqual([]);
        expect(await issueDetail.getByText('How to fix', { exact: true }).isVisible()).toBe(true);
      }
      await page.goto(`${WEB_ORIGIN}/app#organization`);
      await page.getByRole('region', { name: 'Organization settings' }).waitFor();
      expect(
        await page.getByRole('button', { name: 'Create organization', exact: true }).isVisible(),
      ).toBe(true);
      expect(await page.getByLabel('Switch organization', { exact: true }).isVisible()).toBe(true);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`${WEB_ORIGIN}/app#manual-review`);
      const reviewForm = page.locator('.manual-review-groups form').first();
      await reviewForm.getByLabel('Review state').selectOption('needs_review');
      await reviewForm
        .getByLabel('Reviewer notes (optional)')
        .fill('Keyboard review: check the menu with a human reviewer.');
      const savedReview = page.waitForResponse(
        (response) =>
          response.url().includes('/v1/manual-checks/') && response.request().method() === 'PATCH',
      );
      await reviewForm.getByRole('button', { name: 'Save human review' }).click();
      expect((await savedReview).status()).toBe(200);
      await page.reload();
      await page.locator('.manual-review-groups form').first().getByLabel('Review state').waitFor();
      expect(
        await page
          .locator('.manual-review-groups form')
          .first()
          .getByLabel('Review state')
          .inputValue(),
      ).toBe('needs_review');

      for (const expectedStatus of ['fixed', 'regressed'] as const) {
        imageFixed = expectedStatus === 'fixed';
        const previousScan = await database.scan.findFirst({
          where: { siteId },
          orderBy: { createdAt: 'desc' },
        });
        await page.goto(`${WEB_ORIGIN}/app#scans`);
        await page.getByRole('button', { name: 'Scan this website', exact: true }).click();
        await expect
          .poll(
            async () => {
              const latest = await database.scan.findFirst({
                where: { siteId },
                orderBy: { createdAt: 'desc' },
              });
              return latest?.id !== previousScan?.id ? latest?.status : null;
            },
            { timeout: 30_000, interval: 250 },
          )
          .toBe('completed');
        const finding = await database.accessibilityIssue.findFirst({
          where: { siteId, axeRuleId: 'image-alt' },
        });
        expect(finding?.status).toBe(expectedStatus);
        await page.goto(`${WEB_ORIGIN}/app#issues`);
        await expect
          .poll(() => page.locator(`.issue-card .status-${expectedStatus}`).count(), {
            timeout: 10_000,
          })
          .toBeGreaterThan(0);
        await page.getByRole('button', { name: 'View problem and fix' }).first().click();
        const detail = page.getByRole('region', { name: 'An image needs a text alternative' });
        await detail.locator(`.status-${expectedStatus}`).waitFor();
      }
      await page.goto(`${WEB_ORIGIN}/app#organization`);
      const addMember = page.getByRole('form', { name: 'Add team member' });
      await addMember.getByLabel('Account email').fill(emailB);
      const memberAdded = page.waitForResponse(
        (response) =>
          response.url().endsWith('/memberships') && response.request().method() === 'POST',
      );
      await addMember.getByRole('button', { name: 'Add team member', exact: true }).click();
      expect((await memberAdded).status()).toBe(201);
      const memberRow = page.locator('.team-list > li').filter({ hasText: emailB });
      await memberRow.getByRole('combobox').selectOption('admin');
      const roleSaved = page.waitForResponse(
        (response) =>
          response.url().includes('/memberships/') && response.request().method() === 'PATCH',
      );
      await memberRow.getByRole('button', { name: 'Save role' }).click();
      expect((await roleSaved).status()).toBe(200);
      await memberRow.getByText(`Remove access for ${emailB}`, { exact: true }).click();
      const memberRemoved = page.waitForResponse(
        (response) =>
          response.url().includes('/memberships/') && response.request().method() === 'DELETE',
      );
      await memberRow.getByRole('button', { name: 'Remove team access' }).click();
      expect((await memberRemoved).status()).toBe(204);
      await expect.poll(() => memberRow.count()).toBe(0);
      for (const route of [
        'overview',
        'sites',
        'site-overview',
        'scans',
        'issues',
        'evidence',
        'manual-review',
        'organization',
        'billing',
        'profile',
        'security',
      ]) {
        await page.goto(`${WEB_ORIGIN}/app#${route}`);
        await page.getByRole('heading', { level: 1 }).waitFor();
        await page.reload();
        await page.getByRole('heading', { level: 1 }).waitFor();
        for (const width of [1440, 1024, 768, 390, 320]) {
          await page.setViewportSize({ width, height: 900 });
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
            `${route} overflow at ${width}px`,
          ).toBe(true);
          if (width === 1440 || width === 320)
            await page.screenshot({
              path: `test-results/accesspulse-${route}-${width}.png`,
              fullPage: true,
            });
        }
        expect(await page.locator('.form-error').allTextContents()).toEqual([]);
      }
      await page.goto(`${WEB_ORIGIN}/app#overview`);
      await page.goto(`${WEB_ORIGIN}/app#sites`);
      await page.goBack();
      expect(new URL(page.url()).hash).toBe('#overview');
      await page.goForward();
      expect(new URL(page.url()).hash).toBe('#sites');
      await context.close();
    });
  },
);
