import { MVP_SCAN_LIMITS, SCAN_BUDGET_VERSION, type RequestScanInput } from '@accesspulse/shared';
import { Injectable } from '@nestjs/common';

import { AppException } from '../common/app.exception.js';

export interface ScanEntitlements {
  maximumPages: number;
  maximumCrawlDepth: number;
  maximumActiveScansPerSite: number;
  maximumActiveScansPerOrganization: number;
}

@Injectable()
export class EntitlementsService {
  forOrganization(organizationId: string): ScanEntitlements {
    void organizationId;
    return {
      maximumPages: MVP_SCAN_LIMITS.maximumPages,
      maximumCrawlDepth: MVP_SCAN_LIMITS.maximumCrawlDepth,
      maximumActiveScansPerSite: MVP_SCAN_LIMITS.maximumActiveScansPerSite,
      maximumActiveScansPerOrganization: MVP_SCAN_LIMITS.maximumActiveScansPerOrganization,
    };
  }

  trustedBudget(
    organizationId: string,
    siteLimits: { maxPages: number; maxDepth: number },
    request: RequestScanInput,
  ) {
    const entitlement = this.forOrganization(organizationId);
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
      crawlerConcurrency: MVP_SCAN_LIMITS.crawlerConcurrency,
    } as const;
  }
}
