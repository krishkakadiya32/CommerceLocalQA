import { createServer, type Server } from 'node:http';

import { createDatabaseClient, type DatabaseClient } from '@accesspulse/db';
import {
  isSameOrigin,
  type BrowserNetworkSecurityPolicy,
} from '@accesspulse/shared/network-security';
import { S3ArtifactStorage } from '@accesspulse/storage';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ArtifactWriter } from './artifact-writer.js';
import { PlaywrightSinglePageScanner } from './single-page-scanner.js';

const enabled = process.env.RUN_M7_E2E === 'true';

class ExplicitLocalFixturePolicy implements BrowserNetworkSecurityPolicy {
  constructor(private readonly origin: string) {}

  validateInitialNavigation(input: string) {
    return this.validate(input);
  }
  validateDocumentNavigation(input: string) {
    return this.validate(input);
  }
  validateSubresource(input: string) {
    return this.validate(input);
  }
  normalizeDiscoveredUrl(input: string) {
    return new URL(input, this.origin).href;
  }
  private validate(input: string) {
    if (!isSameOrigin(this.origin, input))
      return Promise.reject(new Error('fixture origin denied'));
    return Promise.resolve({
      url: new URL(input).href,
      addresses: [{ address: '127.0.0.1', family: 4 as const }],
    });
  }
}

describe.skipIf(!enabled)(
  'M7 real Playwright to private S3 evidence flow',
  { timeout: 45_000 },
  () => {
    let database: DatabaseClient;
    let server: Server;
    let origin: string;
    let organizationId: string;
    let objectKey: string | undefined;
    const storage = new S3ArtifactStorage({
      endpoint: process.env.S3_ENDPOINT ?? 'http://localhost:9000',
      region: process.env.S3_REGION ?? 'us-east-1',
      bucket: process.env.S3_BUCKET ?? 'accesspulse-local',
      accessKeyId: process.env.S3_ACCESS_KEY_ID ?? 'accesspulse_minio_local',
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? 'accesspulse_minio_local_only',
      forcePathStyle: true,
    });

    beforeAll(async () => {
      const databaseUrl =
        process.env.DATABASE_URL ??
        'postgresql://accesspulse:accesspulse_local_only@localhost:5432/accesspulse?schema=public';
      database = createDatabaseClient(databaseUrl);
      server = createServer((_request, response) => {
        response
          .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
          .end(
            '<!doctype html><html lang="en"><head><title>M7 fixture</title></head><body><main><h1>Fixture</h1><img id="hero"></main></body></html>',
          );
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      origin = `http://fixture.accesspulse.test:${(server.address() as { port: number }).port}`;
    });

    afterAll(async () => {
      if (objectKey) await storage.deleteObject(objectKey).catch(() => undefined);
      if (organizationId) {
        await database.organization
          .delete({ where: { id: organizationId } })
          .catch(() => undefined);
      }
      await database.$disconnect();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    it('runs axe, stores a bounded PNG, persists integrity metadata, and authorizes the object', async () => {
      const organization = await database.organization.create({
        data: { name: 'M7 E2E Fixture', slug: `m7-e2e-${crypto.randomUUID()}` },
      });
      organizationId = organization.id;
      const site = await database.site.create({
        data: { organizationId, name: 'M7 fixture', origin, normalizedOrigin: origin },
      });
      const scan = await database.scan.create({
        data: {
          organizationId,
          siteId: site.id,
          idempotencyKey: crypto.randomUUID(),
          trigger: 'manual',
          status: 'completed',
          configSnapshot: {},
          completedAt: new Date(),
        },
      });
      const scanner = new PlaywrightSinglePageScanner({
        create: (siteOrigin) => new ExplicitLocalFixturePolicy(siteOrigin),
      });
      const result = await scanner.scan(site.id, origin, {
        version: 1,
        maximumPages: 1,
        maximumCrawlDepth: 0,
        maximumRedirects: 3,
        maximumTotalRuntimeMs: 20_000,
        perPageTimeoutMs: 8_000,
        maximumResponseBytes: 2_097_152,
        maximumRequestsPerPage: 50,
        crawlerConcurrency: 1,
      });
      expect(result.findings.map((finding) => finding.axeRuleId)).toContain('image-alt');
      expect(result.screenshot?.contentType).toBe('image/png');
      const page = await database.scannedPage.create({
        data: {
          organizationId,
          siteId: site.id,
          scanId: scan.id,
          normalizedRoute: '/',
          finalUrl: result.finalUrl,
          outcome: 'completed',
        },
      });
      const artifact = await new ArtifactWriter(database, storage, {
        maximumBytes: 1_500_000,
        organizationQuotaBytes: 10_000_000,
        retentionDays: 30,
      }).persistScreenshot({
        organizationId,
        siteId: site.id,
        scanId: scan.id,
        scannedPageId: page.id,
        body: result.screenshot!.body,
        contentType: 'image/png',
      });
      objectKey = artifact.objectKey;
      expect(artifact).toMatchObject({
        organizationId,
        siteId: site.id,
        scanId: scan.id,
        scannedPageId: page.id,
        status: 'available',
        contentType: 'image/png',
      });
      expect(artifact.objectKey).toMatch(/^artifacts\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/u);
      expect(artifact.checksumSha256).toMatch(/^[0-9a-f]{64}$/u);
      const accessUrl = await storage.signedGetUrl(artifact.objectKey, 30);
      const response = await fetch(accessUrl);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('image/png');
    });
  },
);
