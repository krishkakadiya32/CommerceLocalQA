import { describe, expect, it } from 'vitest';

import { MVP_SCAN_LIMITS } from './constants.js';
import { addMembershipSchema, scanJobSchema, signUpSchema } from './schemas.js';

const budget = {
  version: 1 as const,
  maximumPages: MVP_SCAN_LIMITS.maximumPages,
  maximumCrawlDepth: MVP_SCAN_LIMITS.maximumCrawlDepth,
  maximumRedirects: MVP_SCAN_LIMITS.maximumRedirects,
  maximumTotalRuntimeMs: MVP_SCAN_LIMITS.maximumTotalRuntimeMs,
  perPageTimeoutMs: MVP_SCAN_LIMITS.perPageTimeoutMs,
  maximumResponseBytes: MVP_SCAN_LIMITS.maximumResponseBytes,
  maximumRequestsPerPage: MVP_SCAN_LIMITS.maximumRequestsPerPage,
  crawlerConcurrency: MVP_SCAN_LIMITS.crawlerConcurrency,
};

describe('scanJobSchema', () => {
  it('accepts the versioned identifier and trusted-budget queue contract', () => {
    expect(
      scanJobSchema.parse({
        schemaVersion: 2,
        organizationId: 'org_1',
        siteId: 'site_1',
        scanId: 'scan_1',
        budget,
      }),
    ).toEqual({
      schemaVersion: 2,
      organizationId: 'org_1',
      siteId: 'site_1',
      scanId: 'scan_1',
      budget,
    });
  });

  it('rejects secret-bearing or unknown fields', () => {
    expect(() =>
      scanJobSchema.strict().parse({
        schemaVersion: 2,
        organizationId: 'org_1',
        siteId: 'site_1',
        scanId: 'scan_1',
        budget,
        token: 'must-not-cross-the-queue-boundary',
      }),
    ).toThrow();
  });
});

describe('M1 input schemas', () => {
  it('normalizes account email while rejecting mass-assigned fields', () => {
    expect(
      signUpSchema.parse({
        email: '  USER@Example.COM ',
        password: 'A sufficiently long password',
      }).email,
    ).toBe('user@example.com');
    expect(() =>
      signUpSchema.parse({
        email: 'user@example.com',
        password: 'A sufficiently long password',
        organizationId: 'attacker-controlled',
      }),
    ).toThrow();
  });

  it('does not allow membership creation to grant owner', () => {
    expect(() => addMembershipSchema.parse({ email: 'user@example.com', role: 'owner' })).toThrow();
  });
});
