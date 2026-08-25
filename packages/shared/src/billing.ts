import { MVP_SCAN_LIMITS } from './constants.js';

export const BILLING_PLAN_KEYS = ['free', 'starter', 'growth', 'agency'] as const;
export type BillingPlanKey = (typeof BILLING_PLAN_KEYS)[number];

export const PAID_BILLING_PLAN_KEYS = ['starter', 'growth', 'agency'] as const;
export type PaidBillingPlanKey = (typeof PAID_BILLING_PLAN_KEYS)[number];

export const BILLING_STATUSES = [
  'free',
  'trialing',
  'active',
  'past_due',
  'unpaid',
  'cancelled',
  'incomplete',
  'incomplete_expired',
  'paused',
] as const;
export type BillingStatus = (typeof BILLING_STATUSES)[number];

export interface PlanEntitlements {
  maximumSites: number;
  maximumScansPerPeriod: number;
  maximumPages: number;
  maximumCrawlDepth: number;
  crawlerConcurrency: number;
  maximumActiveScansPerSite: number;
  maximumActiveScansPerOrganization: number;
  artifactOrganizationQuotaBytes: number;
  artifactRetentionDays: number;
  artifactMaximumBytes: number;
}

export interface PlanDefinition {
  key: BillingPlanKey;
  name: string;
  entitlements: PlanEntitlements;
}

const MIB = 1_024 * 1_024;

export const PLAN_CATALOG = {
  free: {
    key: 'free',
    name: 'Free',
    entitlements: {
      maximumSites: 10,
      maximumScansPerPeriod: 25,
      maximumPages: 5,
      maximumCrawlDepth: 1,
      crawlerConcurrency: 1,
      maximumActiveScansPerSite: 1,
      maximumActiveScansPerOrganization: MVP_SCAN_LIMITS.maximumActiveScansPerOrganization,
      artifactOrganizationQuotaBytes: 25 * MIB,
      artifactRetentionDays: 7,
      artifactMaximumBytes: 1_500_000,
    },
  },
  starter: {
    key: 'starter',
    name: 'Starter',
    entitlements: {
      maximumSites: 20,
      maximumScansPerPeriod: 100,
      maximumPages: 10,
      maximumCrawlDepth: 2,
      crawlerConcurrency: 2,
      maximumActiveScansPerSite: 1,
      maximumActiveScansPerOrganization: MVP_SCAN_LIMITS.maximumActiveScansPerOrganization,
      artifactOrganizationQuotaBytes: 250 * MIB,
      artifactRetentionDays: 30,
      artifactMaximumBytes: 1_500_000,
    },
  },
  growth: {
    key: 'growth',
    name: 'Growth',
    entitlements: {
      maximumSites: 50,
      maximumScansPerPeriod: 500,
      maximumPages: MVP_SCAN_LIMITS.maximumPages,
      maximumCrawlDepth: MVP_SCAN_LIMITS.maximumCrawlDepth,
      crawlerConcurrency: MVP_SCAN_LIMITS.crawlerConcurrency,
      maximumActiveScansPerSite: 1,
      maximumActiveScansPerOrganization: 5,
      artifactOrganizationQuotaBytes: 2 * 1_024 * MIB,
      artifactRetentionDays: 60,
      artifactMaximumBytes: 1_500_000,
    },
  },
  agency: {
    key: 'agency',
    name: 'Agency',
    entitlements: {
      maximumSites: 200,
      maximumScansPerPeriod: 2_000,
      maximumPages: MVP_SCAN_LIMITS.maximumPages,
      maximumCrawlDepth: MVP_SCAN_LIMITS.maximumCrawlDepth,
      crawlerConcurrency: MVP_SCAN_LIMITS.crawlerConcurrency,
      maximumActiveScansPerSite: 1,
      maximumActiveScansPerOrganization: 5,
      artifactOrganizationQuotaBytes: 10 * 1_024 * MIB,
      artifactRetentionDays: 90,
      artifactMaximumBytes: 1_500_000,
    },
  },
} as const satisfies Record<BillingPlanKey, PlanDefinition>;

export function isPaidEntitlementStatus(status: BillingStatus): boolean {
  return status === 'active' || status === 'trialing';
}

export function resolveEffectivePlan(
  planKey: string | null | undefined,
  status: string | null | undefined,
): PlanDefinition {
  if (
    !planKey ||
    !(planKey in PLAN_CATALOG) ||
    !status ||
    !isPaidEntitlementStatus(status as BillingStatus)
  ) {
    return PLAN_CATALOG.free;
  }
  return PLAN_CATALOG[planKey as BillingPlanKey];
}

export function currentUtcBillingPeriod(now = new Date()): { start: Date; end: Date } {
  return {
    start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)),
    end: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)),
  };
}
