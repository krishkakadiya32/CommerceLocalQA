import { describe, expect, it } from 'vitest';

import { MVP_SCAN_LIMITS } from './constants.js';
import {
  addMembershipSchema,
  scanJobSchema,
  signUpSchema,
  supportRequestSchema,
} from './schemas.js';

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

describe('supportRequestSchema', () => {
  it('normalizes contact details and rejects headers, short messages, and extra fields', () => {
    const request = {
      name: 'Alex Customer',
      email: 'alex@example.test',
      subject: 'Scan results question',
      message: 'I need help understanding the latest scan results.',
    };
    expect(
      supportRequestSchema.parse({
        name: '  Alex Customer ',
        email: ' ALEX@Example.COM ',
        subject: ' Scan results question ',
        message: ' I need help understanding the latest scan results. ',
      }),
    ).toEqual({
      name: 'Alex Customer',
      email: 'alex@example.com',
      subject: 'Scan results question',
      message: 'I need help understanding the latest scan results.',
    });
    expect(() =>
      supportRequestSchema.parse({ ...request, subject: 'Hello\nBcc: attacker@example.test' }),
    ).toThrow();
    expect(() => supportRequestSchema.parse({ ...request, message: 'Too short' })).toThrow();
    expect(() =>
      supportRequestSchema.parse({ ...request, organizationId: 'foreign-tenant' }),
    ).toThrow();
  });
});
