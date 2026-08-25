import {
  CRAWL_SCOPE_VERSION,
  SCANNER_VERSION,
  SCAN_AUDIT_ACTIONS,
  SCAN_CONTRACT_VERSION,
  idempotencyKeySchema,
  scanJobSchema,
  type ScanHistoryQueryInput,
  type RequestScanInput,
  currentUtcBillingPeriod,
} from '@accesspulse/shared';
import { FINGERPRINT_VERSION } from '@accesspulse/shared/scanner-evidence';
import { NetworkSecurityError } from '@accesspulse/shared/network-security';
import { Injectable } from '@nestjs/common';

import { AppException } from '../common/app.exception.js';
import type { AuthContext, TenantContext } from '../common/request-context.js';
import { DatabaseService } from '../database/database.service.js';
import { SitesService } from '../sites/sites.service.js';
import { EntitlementsService } from './entitlements.service.js';
import { ScanDestinationService } from './scan-destination.service.js';
import { ScanQueueService } from './scan-queue.service.js';

const scanSelection = {
  id: true,
  siteId: true,
  trigger: true,
  status: true,
  configSnapshot: true,
  createdAt: true,
  queuedAt: true,
  enqueuedAt: true,
  startedAt: true,
  finishedAt: true,
  completedAt: true,
  failedAt: true,
  cancelledAt: true,
  errorCode: true,
  attemptCount: true,
  pagesScanned: true,
  requestsMade: true,
  coverageComplete: true,
  pagesDiscovered: true,
  pagesAttempted: true,
  pagesCompleted: true,
  pagesFailed: true,
  budgetExhausted: true,
  partialReason: true,
  newIssues: true,
  fixedIssues: true,
  regressedIssues: true,
  pages: {
    orderBy: { createdAt: 'asc' as const },
    take: 25,
    select: {
      id: true,
      finalUrl: true,
      normalizedRoute: true,
      httpStatus: true,
      title: true,
      outcome: true,
      issueCount: true,
      requestCount: true,
      responseBytes: true,
      durationMs: true,
      depth: true,
      discoveryParentUrl: true,
      failureCode: true,
      completedAt: true,
      artifacts: {
        where: { status: 'available' as const, deletedAt: null },
        take: 1,
        select: {
          id: true,
          artifactType: true,
          contentType: true,
          byteSize: true,
          createdAt: true,
          retentionUntil: true,
        },
      },
    },
  },
  _count: { select: { pages: true, occurrences: true } },
};

const scanDetailSelection = {
  ...scanSelection,
  site: { select: { id: true, name: true, origin: true } },
  pages: {
    orderBy: { createdAt: 'asc' as const },
    take: 25,
    select: {
      ...scanSelection.pages.select,
      occurrences: {
        orderBy: { createdAt: 'asc' as const },
        take: 200,
        select: {
          id: true,
          impact: true,
          stableLocator: true,
          summary: true,
          htmlSnippet: true,
          issue: {
            select: {
              id: true,
              axeRuleId: true,
              title: true,
              description: true,
              helpUrl: true,
              axeTags: true,
              fingerprintVersion: true,
            },
          },
        },
      },
    },
  },
};

@Injectable()
export class ScansService {
  constructor(
    private readonly database: DatabaseService,
    private readonly sites: SitesService,
    private readonly entitlements: EntitlementsService,
    private readonly destination: ScanDestinationService,
    private readonly queue: ScanQueueService,
  ) {}

  async request(
    tenant: TenantContext,
    auth: AuthContext,
    siteId: string,
    idempotencyKeyInput: string | undefined,
    input: RequestScanInput,
    correlationId: string,
  ) {
    const key = idempotencyKeySchema.safeParse(idempotencyKeyInput);
    if (!key.success) {
      throw new AppException(400, {
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        title: 'Valid idempotency key required',
        detail: 'Provide an Idempotency-Key header containing 8 to 128 safe characters.',
      });
    }

    await this.sites.expireStale(tenant.organizationId);
    const candidate = await this.database.client.site.findFirst({
      where: { id: siteId, organizationId: tenant.organizationId, archivedAt: null },
      select: {
        id: true,
        origin: true,
        status: true,
        verifiedAt: true,
        verificationExpiresAt: true,
        maxPages: true,
        maxDepth: true,
      },
    });
    if (!candidate) throw this.sites.notFound();
    this.assertVerified(candidate);
    try {
      await this.destination.validate(candidate.origin);
    } catch (error) {
      if (error instanceof NetworkSecurityError) {
        throw new AppException(422, {
          code: 'SCAN_DESTINATION_UNSAFE',
          title: 'Site destination rejected',
          detail: 'The verified Site no longer resolves to an allowed public destination.',
        });
      }
      throw error;
    }
    const [budget, limits] = await Promise.all([
      this.entitlements.trustedBudget(tenant.organizationId, candidate, input),
      this.entitlements.forOrganization(tenant.organizationId),
    ]);

    const scan = await this.database.client.$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${tenant.organizationId}, 0))`;
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${tenant.organizationId}:${siteId}`}, 0))`;

      const site = await transaction.site.findFirst({
        where: { id: siteId, organizationId: tenant.organizationId, archivedAt: null },
        select: {
          id: true,
          status: true,
          verifiedAt: true,
          verificationExpiresAt: true,
        },
      });
      if (!site) throw this.sites.notFound();
      this.assertVerified(site);

      const existing = await transaction.scan.findUnique({
        where: {
          organizationId_siteId_idempotencyKey: {
            organizationId: tenant.organizationId,
            siteId,
            idempotencyKey: key.data,
          },
        },
        select: scanSelection,
      });
      if (existing) return existing;

      const billingPeriod = currentUtcBillingPeriod();
      const [siteActive, organizationActive, periodUsage] = await Promise.all([
        transaction.scan.count({
          where: {
            organizationId: tenant.organizationId,
            siteId,
            status: { in: ['queued', 'running'] },
          },
        }),
        transaction.scan.count({
          where: { organizationId: tenant.organizationId, status: { in: ['queued', 'running'] } },
        }),
        transaction.scan.count({
          where: {
            organizationId: tenant.organizationId,
            createdAt: { gte: billingPeriod.start, lt: billingPeriod.end },
          },
        }),
      ]);
      if (
        siteActive >= limits.maximumActiveScansPerSite ||
        organizationActive >= limits.maximumActiveScansPerOrganization
      ) {
        throw new AppException(429, {
          code: 'ACTIVE_SCAN_LIMIT_REACHED',
          title: 'Active scan limit reached',
          detail: 'Wait for an active orchestration job to finish before requesting another scan.',
        });
      }
      if (periodUsage >= limits.maximumScansPerPeriod) {
        throw new AppException(429, {
          code: 'SCAN_ALLOWANCE_EXCEEDED',
          title: 'Scan allowance reached',
          detail: 'This organization has used its scan allowance for the current UTC month.',
          details: { maximumScansPerPeriod: limits.maximumScansPerPeriod },
        });
      }

      const created = await transaction.scan.create({
        data: {
          organizationId: tenant.organizationId,
          siteId,
          idempotencyKey: key.data,
          trigger: 'manual',
          configSnapshot: budget,
          scannerVersion: SCANNER_VERSION,
          fingerprintVersion: FINGERPRINT_VERSION,
          crawlScopeVersion: CRAWL_SCOPE_VERSION,
        },
        select: scanSelection,
      });
      await transaction.auditLog.create({
        data: {
          organizationId: tenant.organizationId,
          actorUserId: auth.userId,
          action: SCAN_AUDIT_ACTIONS.requested,
          targetType: 'Scan',
          targetId: created.id,
          metadata: { siteId, trigger: 'manual', budgetVersion: budget.version },
          correlationId,
        },
      });
      return created;
    });

    if (!scan.enqueuedAt && scan.status === 'queued') {
      const payload = scanJobSchema.parse({
        schemaVersion: SCAN_CONTRACT_VERSION,
        organizationId: tenant.organizationId,
        siteId,
        scanId: scan.id,
        budget: scan.configSnapshot,
      });
      try {
        await this.queue.enqueue(payload);
      } catch {
        throw new AppException(503, {
          code: 'SCAN_QUEUE_UNAVAILABLE',
          title: 'Scan queue unavailable',
          detail: 'The scan request is saved. Retry with the same Idempotency-Key.',
        });
      }
      await this.markEnqueued(tenant, auth, scan.id, siteId, correlationId);
    }
    return this.get(tenant, scan.id);
  }

  async list(tenant: TenantContext, siteId: string, query: ScanHistoryQueryInput) {
    const site = await this.database.client.site.findFirst({
      where: { id: siteId, organizationId: tenant.organizationId, archivedAt: null },
      select: { id: true },
    });
    if (!site) throw this.sites.notFound();
    const where = {
      organizationId: tenant.organizationId,
      siteId,
      ...(query.status ? { status: query.status } : {}),
    };
    const [items, total] = await this.database.client.$transaction([
      this.database.client.scan.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        select: scanSelection,
      }),
      this.database.client.scan.count({ where }),
    ]);
    return { items, total, page: query.page, limit: query.limit };
  }

  async get(tenant: TenantContext, scanId: string) {
    const scan = await this.database.client.scan.findFirst({
      where: { id: scanId, organizationId: tenant.organizationId },
      select: scanDetailSelection,
    });
    if (!scan) {
      throw new AppException(404, {
        code: 'RESOURCE_NOT_FOUND',
        title: 'Scan not found',
        detail: 'The scan could not be found.',
      });
    }
    return scan;
  }

  private async markEnqueued(
    tenant: TenantContext,
    auth: AuthContext,
    scanId: string,
    siteId: string,
    correlationId: string,
  ): Promise<void> {
    await this.database.client.$transaction(async (transaction) => {
      const marked = await transaction.scan.updateMany({
        where: { id: scanId, organizationId: tenant.organizationId, siteId, enqueuedAt: null },
        data: { enqueuedAt: new Date() },
      });
      if (marked.count === 1) {
        await transaction.auditLog.create({
          data: {
            organizationId: tenant.organizationId,
            actorUserId: auth.userId,
            action: SCAN_AUDIT_ACTIONS.queued,
            targetType: 'Scan',
            targetId: scanId,
            metadata: { siteId },
            correlationId,
          },
        });
      }
    });
  }

  private assertVerified(site: {
    status: string;
    verifiedAt: Date | null;
    verificationExpiresAt: Date | null;
  }): void {
    if (
      site.status !== 'active' ||
      !site.verifiedAt ||
      !site.verificationExpiresAt ||
      site.verificationExpiresAt <= new Date()
    ) {
      throw new AppException(409, {
        code: 'SITE_VERIFICATION_REQUIRED',
        title: 'Current Site verification required',
        detail: 'Verify ownership of this Site before requesting a scan.',
      });
    }
  }
}
