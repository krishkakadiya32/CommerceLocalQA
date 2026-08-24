import { createDatabaseClient, type DatabaseClient } from '@accesspulse/db';
import {
  MVP_SCAN_LIMITS,
  SCAN_CONTRACT_VERSION,
  scanJobSchema,
  type ScanBudget,
  type ScanJob,
} from '@accesspulse/shared';
import { createIssueFingerprint } from '@accesspulse/shared/scanner-evidence';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ScanProcessor, type SafeWorkerLogger } from './scan-processor.js';
import {
  SinglePageScannerError,
  type SinglePageScannerContract,
  type SinglePageScanResult,
} from './single-page-scanner.js';

const databaseUrl =
  process.env.DATABASE_URL ??
  'postgresql://accesspulse:accesspulse_local_only@localhost:5432/accesspulse?schema=public';
const runId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const budget: ScanBudget = {
  version: 1,
  maximumPages: 1,
  maximumCrawlDepth: 0,
  maximumRedirects: MVP_SCAN_LIMITS.maximumRedirects,
  maximumTotalRuntimeMs: 10_000,
  perPageTimeoutMs: 5_000,
  maximumResponseBytes: MVP_SCAN_LIMITS.maximumResponseBytes,
  maximumRequestsPerPage: MVP_SCAN_LIMITS.maximumRequestsPerPage,
  crawlerConcurrency: 1,
};

class CapturingLogger implements SafeWorkerLogger {
  entries: Array<Record<string, string | number | null>> = [];
  info(fields: Record<string, string | number | null>): void {
    this.entries.push(fields);
  }
  error(fields: Record<string, string | number | null>): void {
    this.entries.push(fields);
  }
}

describe('M4 worker persistence and lease heartbeat', () => {
  let database: DatabaseClient;
  let organizationId: string;
  let siteId: string;
  const logger = new CapturingLogger();

  beforeAll(async () => {
    database = createDatabaseClient(databaseUrl);
    const organization = await database.organization.create({
      data: { name: 'M4 Worker Fixture', slug: `m4-worker-${runId}` },
    });
    organizationId = organization.id;
    const site = await database.site.create({
      data: {
        organizationId,
        name: 'M4 Site',
        origin: 'https://93.184.216.34',
        normalizedOrigin: 'https://93.184.216.34',
        status: 'active',
        verifiedAt: new Date(),
        verificationExpiresAt: new Date(Date.now() + 60_000),
      },
    });
    siteId = site.id;
  });

  afterAll(async () => {
    await database.organization.delete({ where: { id: organizationId } });
    await database.$disconnect();
  });

  async function createScan(suffix: string) {
    return database.scan.create({
      data: {
        organizationId,
        siteId,
        idempotencyKey: `m4-${suffix}-${runId}`,
        trigger: 'manual',
        configSnapshot: budget,
      },
    });
  }

  function payload(scanId: string): ScanJob {
    return scanJobSchema.parse({
      schemaVersion: SCAN_CONTRACT_VERSION,
      organizationId,
      siteId,
      scanId,
      budget,
    });
  }

  function successfulResult(): SinglePageScanResult {
    const stableLocator = '#hero';
    return {
      normalizedRoute: '/',
      finalUrl: 'https://93.184.216.34/',
      httpStatus: 200,
      title: 'Fixture',
      durationMs: 25,
      requestCount: 3,
      responseBytes: 1_024,
      blockedRequestCount: 1,
      discoveredLinks: [],
      findings: [
        {
          axeRuleId: 'image-alt',
          impact: 'critical',
          title: 'Images must have alternate text',
          description: 'Ensures images have alternate text.',
          helpUrl: 'https://dequeuniversity.com/rules/axe/image-alt',
          tags: ['wcag2a', 'wcag111'],
          stableLocator,
          evidenceHash: 'a'.repeat(64),
          failureSummary: 'Fix the missing alternate text.',
          htmlSnippet: '<img id="hero">',
          axeTarget: ['#hero'],
          fingerprint: createIssueFingerprint({
            siteId,
            normalizedRoute: '/',
            axeRuleId: 'image-alt',
            stableLocator,
          }),
        },
      ],
    };
  }

  it('atomically persists one page, normalized issue, occurrence, counters, and safe audit data', async () => {
    const scan = await createScan('persist');
    const scanner: SinglePageScannerContract = { scan: () => Promise.resolve(successfulResult()) };
    const processor = new ScanProcessor(
      database,
      { validate: () => Promise.resolve() },
      1_000,
      logger,
      scanner,
    );
    await expect(processor.process(payload(scan.id), `scan-${scan.id}`, 0)).resolves.toMatchObject({
      state: 'completed',
    });
    const stored = await database.scan.findUniqueOrThrow({
      where: { id: scan.id },
      include: { pages: { include: { occurrences: { include: { issue: true } } } } },
    });
    expect(stored).toMatchObject({ status: 'completed', pagesScanned: 1, requestsMade: 3 });
    expect(stored.pages).toHaveLength(1);
    expect(stored.pages[0]).toMatchObject({ outcome: 'completed', issueCount: 1 });
    expect(stored.pages[0]!.occurrences).toHaveLength(1);
    expect(stored.pages[0]!.occurrences[0]).toMatchObject({
      stableLocator: '#hero',
      htmlSnippet: '<img id="hero">',
      issue: { axeRuleId: 'image-alt', fingerprintVersion: 1 },
    });
    await expect(processor.process(payload(scan.id), `scan-${scan.id}`, 1)).resolves.toMatchObject({
      duplicateDelivery: true,
    });
    await expect(database.scannedPage.count({ where: { scanId: scan.id } })).resolves.toBe(1);
    expect(JSON.stringify(logger.entries)).not.toMatch(
      /authorization|cookie|password|session token/i,
    );
  });

  it('extends only its active lease and keeps duplicate delivery from stealing it', async () => {
    const scan = await createScan('heartbeat');
    let release: (() => void) | undefined;
    let entered: (() => void) | undefined;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const scanner: SinglePageScannerContract = {
      scan: async () => {
        entered?.();
        await waiting;
        return successfulResult();
      },
    };
    const processor = new ScanProcessor(
      database,
      { validate: () => Promise.resolve() },
      600,
      logger,
      scanner,
    );
    const active = processor.process(payload(scan.id), `scan-${scan.id}`, 0);
    await started;
    const firstLease = await database.scan.findUniqueOrThrow({ where: { id: scan.id } });
    await new Promise((resolve) => setTimeout(resolve, 450));
    const extended = await database.scan.findUniqueOrThrow({ where: { id: scan.id } });
    expect(extended.leaseExpiresAt!.getTime()).toBeGreaterThan(
      firstLease.leaseExpiresAt!.getTime(),
    );
    await expect(processor.process(payload(scan.id), `scan-${scan.id}`, 1)).resolves.toMatchObject({
      state: 'running',
      duplicateDelivery: true,
    });
    release?.();
    await expect(active).resolves.toMatchObject({ state: 'completed' });
  });

  it('persists a bounded failed-page outcome and structured category', async () => {
    const scan = await createScan('failed-page');
    const scanner: SinglePageScannerContract = {
      scan: () =>
        Promise.reject(
          new SinglePageScannerError('PAGE_NAVIGATION_TIMEOUT', {
            finalUrl: 'https://93.184.216.34/',
            httpStatus: null,
            durationMs: 500,
            requestCount: 1,
            responseBytes: 0,
          }),
        ),
    };
    const processor = new ScanProcessor(
      database,
      { validate: () => Promise.resolve() },
      1_000,
      logger,
      scanner,
    );
    await expect(processor.process(payload(scan.id), `scan-${scan.id}`, 0)).rejects.toMatchObject({
      code: 'PAGE_NAVIGATION_TIMEOUT',
    });
    await expect(
      database.scan.findUniqueOrThrow({ where: { id: scan.id }, include: { pages: true } }),
    ).resolves.toMatchObject({
      status: 'failed',
      errorCode: 'PAGE_NAVIGATION_TIMEOUT',
      pages: [{ outcome: 'failed', failureCode: 'PAGE_NAVIGATION_TIMEOUT' }],
    });
  });
});
