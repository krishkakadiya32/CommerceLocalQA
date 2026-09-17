import { createDatabaseClient, type DatabaseClient } from '@accesspulse/db';
import type { ArtifactStorage } from '@accesspulse/storage';
import { STORAGE_FAILURE_CODES, sha256Hex } from '@accesspulse/storage';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ArtifactRetentionCleaner } from './artifact-retention.js';
import { ArtifactWriter } from './artifact-writer.js';
import { ScanProcessor } from './scan-processor.js';

const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const budget = {
  version: 1 as const,
  maximumPages: 1,
  maximumCrawlDepth: 0,
  maximumRedirects: 3,
  maximumTotalRuntimeMs: 120_000,
  perPageTimeoutMs: 15_000,
  maximumResponseBytes: 2_097_152,
  maximumRequestsPerPage: 50,
  crawlerConcurrency: 1,
};

class MemoryStorage implements ArtifactStorage {
  readonly objects = new Map<string, Uint8Array>();
  failPut = false;
  failDelete = false;
  putObject(input: {
    objectKey: string;
    body: Uint8Array;
    contentType: 'image/png';
    checksumSha256: string;
  }): Promise<void> {
    if (this.failPut) return Promise.reject(new Error('fixture upload failure'));
    this.objects.set(input.objectKey, input.body);
    return Promise.resolve();
  }
  deleteObject(objectKey: string): Promise<void> {
    if (this.failDelete) return Promise.reject(new Error('fixture delete failure'));
    this.objects.delete(objectKey);
    return Promise.resolve();
  }
  signedGetUrl(objectKey: string, expiresInSeconds: number): Promise<string> {
    return Promise.resolve(`https://signed.test/${objectKey}?ttl=${expiresInSeconds}`);
  }
  objectExists(objectKey: string): Promise<boolean> {
    return Promise.resolve(this.objects.has(objectKey));
  }
}

describe('M7 artifact writer and retention', () => {
  let database: DatabaseClient;
  let organizationId: string;
  let siteId: string;
  let scanId: string;
  let pageIds: string[];
  const storage = new MemoryStorage();

  beforeAll(async () => {
    database = createDatabaseClient(
      process.env.DATABASE_URL ??
        'postgresql://accesspulse:accesspulse_local_only@localhost:5432/accesspulse?schema=public',
    );
    const run = `${Date.now()}-${Math.random()}`;
    const organization = await database.organization.create({
      data: { name: 'M7 artifacts', slug: `m7-artifacts-${run}` },
    });
    organizationId = organization.id;
    const site = await database.site.create({
      data: {
        organizationId,
        name: 'M7 Site',
        origin: `https://m7-${run}.test`,
        normalizedOrigin: `https://m7-${run}.test`,
      },
    });
    siteId = site.id;
    const scan = await database.scan.create({
      data: {
        organizationId,
        siteId,
        idempotencyKey: `m7-${run}`,
        trigger: 'manual',
        configSnapshot: {},
      },
    });
    scanId = scan.id;
    pageIds = [];
    for (let index = 0; index < 5; index += 1) {
      const page = await database.scannedPage.create({
        data: {
          organizationId,
          siteId,
          scanId,
          normalizedRoute: `/m7-${index}`,
          finalUrl: `${site.origin}/m7-${index}`,
        },
      });
      pageIds.push(page.id);
    }
  });

  afterAll(async () => {
    await database.organization.delete({ where: { id: organizationId } }).catch(() => undefined);
    await database.$disconnect();
  });

  it('persists one opaque, checksummed screenshot and is idempotent per page', async () => {
    const writer = new ArtifactWriter(database, storage, {
      maximumBytes: 100,
      organizationQuotaBytes: 1_000,
      retentionDays: 30,
    });
    const input = {
      organizationId,
      siteId,
      scanId,
      scannedPageId: pageIds[0]!,
      body: png,
      contentType: 'image/png' as const,
    };
    const artifact = await writer.persistScreenshot(input);
    const duplicate = await writer.persistScreenshot(input);
    expect(duplicate.id).toBe(artifact.id);
    expect(artifact).toMatchObject({
      status: 'available',
      contentType: 'image/png',
      byteSize: png.byteLength,
      checksumSha256: sha256Hex(png),
    });
    expect(artifact.objectKey).toMatch(/^artifacts\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/);
    expect(artifact.objectKey).not.toMatch(/^\/+/);
    expect(storage.objects.has(artifact.objectKey)).toBe(true);
    expect(await storage.objectExists(artifact.objectKey)).toBe(true);
  });

  it('rejects size/quota overflow and removes metadata after an upload failure', async () => {
    const tooSmall = new ArtifactWriter(database, storage, {
      maximumBytes: 8,
      organizationQuotaBytes: 1_000,
      retentionDays: 30,
    });
    await expect(
      tooSmall.persistScreenshot({
        organizationId,
        siteId,
        scanId,
        scannedPageId: pageIds[1]!,
        body: png,
        contentType: 'image/png',
      }),
    ).rejects.toThrow(STORAGE_FAILURE_CODES.tooLarge);
    const noQuota = new ArtifactWriter(database, storage, {
      maximumBytes: 100,
      organizationQuotaBytes: png.byteLength,
      retentionDays: 30,
    });
    await expect(
      noQuota.persistScreenshot({
        organizationId,
        siteId,
        scanId,
        scannedPageId: pageIds[2]!,
        body: png,
        contentType: 'image/png',
      }),
    ).rejects.toThrow(STORAGE_FAILURE_CODES.quotaExceeded);
    storage.failPut = true;
    const writer = new ArtifactWriter(database, storage, {
      maximumBytes: 100,
      organizationQuotaBytes: 1_000,
      retentionDays: 30,
    });
    await expect(
      writer.persistScreenshot({
        organizationId,
        siteId,
        scanId,
        scannedPageId: pageIds[3]!,
        body: png,
        contentType: 'image/png',
      }),
    ).rejects.toThrow(STORAGE_FAILURE_CODES.uploadFailed);
    storage.failPut = false;
    expect(
      await database.evidenceArtifact.findFirst({ where: { scannedPageId: pageIds[3]! } }),
    ).toBe(null);
  });

  it('deletes only expired metadata, retries failures, and leaves unexpired evidence', async () => {
    const writer = new ArtifactWriter(database, storage, {
      maximumBytes: 100,
      organizationQuotaBytes: 1_000,
      retentionDays: 30,
    });
    const expired = await writer.persistScreenshot({
      organizationId,
      siteId,
      scanId,
      scannedPageId: pageIds[4]!,
      body: png,
      contentType: 'image/png',
    });
    await database.evidenceArtifact.update({
      where: { id: expired.id },
      data: { retentionUntil: new Date(Date.now() - 1_000) },
    });
    const cleaner = new ArtifactRetentionCleaner(database, storage);
    storage.failDelete = true;
    expect(await cleaner.runOnce()).toEqual({ deleted: 0, failed: 1 });
    expect(await database.evidenceArtifact.findUnique({ where: { id: expired.id } })).toMatchObject(
      {
        status: 'delete_failed',
      },
    );
    storage.failDelete = false;
    expect(await cleaner.runOnce()).toEqual({ deleted: 1, failed: 0 });
    expect(await cleaner.runOnce()).toEqual({ deleted: 0, failed: 0 });
    expect(await database.evidenceArtifact.findUnique({ where: { id: expired.id } })).toMatchObject(
      {
        status: 'deleted',
      },
    );
    expect(
      await database.evidenceArtifact.count({
        where: { organizationId, status: 'available', retentionUntil: { gt: new Date() } },
      }),
    ).toBe(1);
  });

  it('preserves completed axe findings when optional screenshot upload fails', async () => {
    const scan = await database.scan.create({
      data: {
        organizationId,
        siteId,
        idempotencyKey: `m7-optional-${Date.now()}`,
        trigger: 'manual',
        configSnapshot: budget,
      },
    });
    storage.failPut = true;
    const writer = new ArtifactWriter(database, storage, {
      maximumBytes: 100,
      organizationQuotaBytes: 1_000,
      retentionDays: 30,
    });
    const processor = new ScanProcessor(
      database,
      { validate: () => Promise.resolve() },
      60_000,
      { info: () => undefined, error: () => undefined },
      {
        scan: () =>
          Promise.resolve({
            normalizedRoute: '/m7-optional',
            finalUrl: 'https://m7-optional.test/m7-optional',
            httpStatus: 200,
            title: 'Optional screenshot',
            durationMs: 1,
            requestCount: 1,
            responseBytes: 100,
            blockedRequestCount: 0,
            discoveredLinks: [],
            screenshot: { body: png, contentType: 'image/png' },
            findings: [
              {
                axeRuleId: 'image-alt',
                impact: 'critical',
                title: 'Images need alternatives',
                description: 'Image alternative',
                helpUrl: 'https://example.test/help',
                tags: ['wcag2a'],
                stableLocator: '#hero',
                evidenceHash: 'f'.repeat(64),
                failureSummary: 'Fix the image',
                htmlSnippet: '<img id="hero">',
                axeTarget: ['#hero'],
                fingerprint: '9'.repeat(64),
              },
            ],
          }),
      },
      writer,
    );
    const result = await processor.process(
      {
        schemaVersion: 2,
        scanId: scan.id,
        siteId,
        organizationId,
        budget,
      },
      `scan-${scan.id}`,
      0,
    );
    storage.failPut = false;
    expect(result.state).toBe('completed');
    expect(await database.accessibilityIssue.count({ where: { lastSeenScanId: scan.id } })).toBe(1);
    expect(await database.issueOccurrence.count({ where: { scanId: scan.id } })).toBe(1);
    expect(await database.evidenceArtifact.count({ where: { scanId: scan.id } })).toBe(0);
  });
});
