import {
  MVP_SCAN_LIMITS,
  SCAN_BUDGET_VERSION,
  resolveEffectivePlan,
  type BillingPlanKey,
  type RequestScanInput,
} from '@accesspulse/shared';
import { Injectable } from '@nestjs/common';

import { AppException } from '../common/app.exception.js';
import { DatabaseService } from '../database/database.service.js';

export interface ScanEntitlements {
  planKey: BillingPlanKey;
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

@Injectable()
export class EntitlementsService {
  constructor(private readonly database: DatabaseService) {}

  async forOrganization(organizationId: string): Promise<ScanEntitlements> {
    const subscription = await this.database.client.subscription.findUnique({
      where: { organizationId },
      select: { planKey: true, status: true },
    });
    const plan = resolveEffectivePlan(subscription?.planKey, subscription?.status);
    return {
      planKey: plan.key,
      ...plan.entitlements,
    };
  }

  async trustedBudget(
    organizationId: string,
    siteLimits: { maxPages: number; maxDepth: number },
    request: RequestScanInput,
  ) {
    const entitlement = await this.forOrganization(organizationId);
    const maximumPages = Math.min(entitlement.maximumPages, siteLimits.maxPages);
    const maximumCrawlDepth = Math.min(entitlement.maximumCrawlDepth, siteLimits.maxDepth);
    if (
      (request.maximumPages !== undefined && request.maximumPages > maximumPages) ||
      (request.maximumCrawlDepth !== undefined && request.maximumCrawlDepth > maximumCrawlDepth)
    ) {
      throw new AppException(400, {
        code: 'SCAN_LIMIT_EXCEEDED',
        title: 'Requested scan limit is too high',
        detail: 'Client scan limits may only reduce the server-controlled limits.',
        details: { maximumPages, maximumCrawlDepth },
      });
    }
    return {
      version: SCAN_BUDGET_VERSION,
      maximumPages: request.maximumPages ?? maximumPages,
      maximumCrawlDepth: request.maximumCrawlDepth ?? maximumCrawlDepth,
      maximumRedirects: MVP_SCAN_LIMITS.maximumRedirects,
      maximumTotalRuntimeMs: MVP_SCAN_LIMITS.maximumTotalRuntimeMs,
      perPageTimeoutMs: MVP_SCAN_LIMITS.perPageTimeoutMs,
      maximumResponseBytes: MVP_SCAN_LIMITS.maximumResponseBytes,
      maximumRequestsPerPage: MVP_SCAN_LIMITS.maximumRequestsPerPage,
      crawlerConcurrency: Math.min(
        entitlement.crawlerConcurrency,
        MVP_SCAN_LIMITS.crawlerConcurrency,
      ),
    } as const;
  }
}
