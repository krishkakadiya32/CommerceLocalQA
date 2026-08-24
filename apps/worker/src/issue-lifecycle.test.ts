import { scanBudgetSchema } from '@accesspulse/shared';
import { describe, expect, it } from 'vitest';

import { canMarkIssueFixed, lifecycleWhenSeen } from './issue-lifecycle.js';

const budget = {
  version: 1 as const,
  maximumPages: 5,
  maximumCrawlDepth: 2,
  maximumRedirects: 3,
  maximumTotalRuntimeMs: 10_000,
  perPageTimeoutMs: 2_000,
  maximumResponseBytes: 100_000,
  maximumRequestsPerPage: 20,
  crawlerConcurrency: 2,
};
const complete = {
  status: 'completed',
  coverageComplete: true,
  scannerVersion: 2,
  fingerprintVersion: 1,
  crawlScopeVersion: 1,
  configSnapshot: budget,
};

describe('central issue lifecycle safety', () => {
  it('maps positive sightings without overriding ignored status', () => {
    expect(lifecycleWhenSeen('open', null)).toMatchObject({ status: 'open' });
    expect(lifecycleWhenSeen('fixed', null)).toMatchObject({ status: 'regressed' });
    expect(lifecycleWhenSeen('regressed', null)).toMatchObject({ status: 'regressed' });
    expect(lifecycleWhenSeen('ignored', 'fixed')).toMatchObject({
      status: 'ignored',
      ignoredPreviousStatus: 'regressed',
    });
  });

  const eligible = (overrides: Partial<Parameters<typeof canMarkIssueFixed>[0]> = {}) =>
    canMarkIssueFixed({
      current: complete,
      previous: complete,
      issueFingerprintVersion: 1,
      issueRoute: '/pricing',
      successfullyScannedRoutes: new Set(['/pricing']),
      parseBudget: (value) => scanBudgetSchema.safeParse(value).data ?? null,
      ...overrides,
    });

  it('allows fixes only for complete, compatible scans covering the exact route', () => {
    expect(eligible()).toBe(true);
    expect(eligible({ successfullyScannedRoutes: new Set(['/']) })).toBe(false);
    expect(eligible({ current: { ...complete, coverageComplete: false } })).toBe(false);
    expect(eligible({ current: { ...complete, status: 'partial' } })).toBe(false);
    expect(eligible({ current: { ...complete, scannerVersion: 3 } })).toBe(false);
    expect(
      eligible({ current: { ...complete, configSnapshot: { ...budget, maximumPages: 4 } } }),
    ).toBe(false);
  });
});
