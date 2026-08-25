import { describe, expect, it } from 'vitest';

import { PLAN_CATALOG, currentUtcBillingPeriod, resolveEffectivePlan } from './billing.js';

describe('server-side billing plan catalog', () => {
  it('uses free entitlements without an approved paid subscription state', () => {
    expect(resolveEffectivePlan(undefined, undefined).key).toBe('free');
    expect(resolveEffectivePlan('agency', 'past_due').key).toBe('free');
    expect(resolveEffectivePlan('growth', 'cancelled').key).toBe('free');
    expect(resolveEffectivePlan('not-a-plan', 'active').key).toBe('free');
  });

  it('grants paid limits only for active or trialing mapped plans', () => {
    expect(resolveEffectivePlan('starter', 'active')).toBe(PLAN_CATALOG.starter);
    expect(resolveEffectivePlan('growth', 'trialing')).toBe(PLAN_CATALOG.growth);
    expect(PLAN_CATALOG.agency.entitlements.maximumSites).toBeGreaterThan(
      PLAN_CATALOG.free.entitlements.maximumSites,
    );
    expect(PLAN_CATALOG.agency.entitlements.artifactOrganizationQuotaBytes).toBeGreaterThan(
      PLAN_CATALOG.free.entitlements.artifactOrganizationQuotaBytes,
    );
  });

  it('uses a deterministic UTC calendar-month usage window', () => {
    const period = currentUtcBillingPeriod(new Date('2026-08-25T23:59:59.000Z'));
    expect(period.start.toISOString()).toBe('2026-08-01T00:00:00.000Z');
    expect(period.end.toISOString()).toBe('2026-09-01T00:00:00.000Z');
  });
});
