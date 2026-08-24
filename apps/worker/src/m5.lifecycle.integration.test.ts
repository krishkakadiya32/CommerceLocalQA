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

import { ScanProcessor } from './scan-processor.js';
import type { SinglePageScannerContract, SinglePageScanResult } from './single-page-scanner.js';

const databaseUrl =
  process.env.DATABASE_URL ??
  'postgresql://accesspulse:accesspulse_local_only@localhost:5432/accesspulse?schema=public';
const runId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;

describe('M5 lifecycle persistence safety', () => {
  let database: DatabaseClient;
  let organizationId: string;
  let siteId: string;
  let issuePresent = true;
  let discoverPricing = true;

  const budget = (maximumPages = 2, maximumCrawlDepth = 1): ScanBudget => ({
    version: 1,
    maximumPages,
    maximumCrawlDepth,
    maximumRedirects: MVP_SCAN_LIMITS.maximumRedirects,
    maximumTotalRuntimeMs: 10_000,
    perPageTimeoutMs: 5_000,
    maximumResponseBytes: MVP_SCAN_LIMITS.maximumResponseBytes,
    maximumRequestsPerPage: MVP_SCAN_LIMITS.maximumRequestsPerPage,
    crawlerConcurrency: 2,
  });

  beforeAll(async () => {
    database = createDatabaseClient(databaseUrl);
    const organization = await database.organization.create({
      data: { name: 'M5 Lifecycle Fixture', slug: `m5-lifecycle-${runId}` },
    });
    organizationId = organization.id;
    const site = await database.site.create({
      data: {
        organizationId,
        name: 'M5 Site',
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

  const scanner: SinglePageScannerContract = {
    scan: (_siteId, _origin, _budget, targetUrl) => {
      const url = new URL(targetUrl ?? 'https://93.184.216.34/');
      const route = `${url.pathname}${url.search}`;
      const stableLocator = '#price-image';
      const findings: SinglePageScanResult['findings'] =
        route === '/pricing' && issuePresent
          ? [
              {
                axeRuleId: 'image-alt',
                impact: 'critical',
                title: 'Images must have alternate text',
                description: 'Ensures images have alternate text.',
                helpUrl: 'https://dequeuniversity.com/rules/axe/image-alt',
                tags: ['wcag2a', 'wcag111'],
                stableLocator,
                evidenceHash: 'b'.repeat(64),
                failureSummary: 'Fix the missing alternate text.',
                htmlSnippet: '<img id="price-image">',
                axeTarget: [stableLocator],
                fingerprint: createIssueFingerprint({
                  siteId,
                  normalizedRoute: route,
                  axeRuleId: 'image-alt',
                  stableLocator,
                }),
              },
            ]
          : [];
      return Promise.resolve({
        normalizedRoute: route,
        finalUrl: url.href,
        httpStatus: 200,
        title: route,
        durationMs: 5,
        requestCount: 1,
        responseBytes: 100,
        blockedRequestCount: 0,
        discoveredLinks: route === '/' && discoverPricing ? ['/pricing'] : [],
        findings,
      } satisfies SinglePageScanResult);
    },
  };

  async function runScan(scanBudget: ScanBudget) {
    const scan = await database.scan.create({
      data: {
        organizationId,
        siteId,
        idempotencyKey: `m5-${crypto.randomUUID()}`,
        trigger: 'manual',
        configSnapshot: scanBudget,
        scannerVersion: 2,
        fingerprintVersion: 1,
        crawlScopeVersion: 1,
      },
    });
    const payload: ScanJob = scanJobSchema.parse({
      schemaVersion: SCAN_CONTRACT_VERSION,
      organizationId,
      siteId,
      scanId: scan.id,
      budget: scanBudget,
    });
    const processor = new ScanProcessor(
      database,
      { validate: () => Promise.resolve() },
      1_000,
      undefined,
      scanner,
    );
    await processor.process(payload, `scan-${scan.id}`, 0);
    return scan.id;
  }

  it('proves open, fixed, regressed, ignored, partial, non-comparable, and route safety', async () => {
    issuePresent = true;
    discoverPricing = true;
    const firstScanId = await runScan(budget());
    let issue = await database.accessibilityIssue.findFirstOrThrow({ where: { siteId } });
    expect(issue).toMatchObject({ status: 'open', firstSeenScanId: firstScanId });

    issuePresent = false;
    await runScan(budget());
    issue = await database.accessibilityIssue.findUniqueOrThrow({ where: { id: issue.id } });
    expect(issue.status).toBe('fixed');
    expect(issue.fixedAt).not.toBeNull();

    issuePresent = true;
    await runScan(budget());
    issue = await database.accessibilityIssue.findUniqueOrThrow({ where: { id: issue.id } });
    expect(issue.status).toBe('regressed');
    expect(issue.regressedAt).not.toBeNull();

    await database.accessibilityIssue.update({
      where: { id: issue.id },
      data: { status: 'ignored', ignoredPreviousStatus: 'regressed', ignoredAt: new Date() },
    });
    const occurrencesBefore = await database.issueOccurrence.count({
      where: { issueId: issue.id },
    });
    await runScan(budget());
    issue = await database.accessibilityIssue.findUniqueOrThrow({ where: { id: issue.id } });
    expect(issue.status).toBe('ignored');
    await expect(database.issueOccurrence.count({ where: { issueId: issue.id } })).resolves.toBe(
      occurrencesBefore + 1,
    );

    await database.accessibilityIssue.update({
      where: { id: issue.id },
      data: { status: 'open', ignoredPreviousStatus: null, ignoredAt: null },
    });
    issuePresent = false;
    const partialScanId = await runScan(budget(1, 1));
    await expect(
      database.scan.findUniqueOrThrow({ where: { id: partialScanId } }),
    ).resolves.toMatchObject({
      status: 'partial',
      coverageComplete: false,
      budgetExhausted: true,
    });
    await expect(
      database.accessibilityIssue.findUniqueOrThrow({ where: { id: issue.id } }),
    ).resolves.toMatchObject({
      status: 'open',
    });

    await runScan(budget(2, 2));
    await expect(
      database.accessibilityIssue.findUniqueOrThrow({ where: { id: issue.id } }),
    ).resolves.toMatchObject({
      status: 'open',
    });

    discoverPricing = false;
    await runScan(budget());
    await expect(
      database.accessibilityIssue.findUniqueOrThrow({ where: { id: issue.id } }),
    ).resolves.toMatchObject({
      status: 'open',
    });
  });
});
