import {
  SITE_AUDIT_ACTIONS,
  type CreateSiteInput,
  type UpdateSiteInput,
} from '@accesspulse/shared';
import {
  NetworkSecurityError,
  normalizePublicWebsiteOrigin,
} from '@accesspulse/shared/network-security';
import { Injectable } from '@nestjs/common';

import { AppException } from '../common/app.exception.js';
import type { AuthContext, TenantContext } from '../common/request-context.js';
import { DatabaseService } from '../database/database.service.js';
import { EntitlementsService } from '../scans/entitlements.service.js';

const siteSelection = {
  id: true,
  name: true,
  origin: true,
  normalizedOrigin: true,
  status: true,
  verifiedAt: true,
  verificationExpiresAt: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
  verifications: {
    orderBy: { createdAt: 'desc' as const },
    take: 1,
    select: {
      id: true,
      method: true,
      status: true,
      expiresAt: true,
      verifiedAt: true,
      failureCode: true,
      createdAt: true,
      updatedAt: true,
    },
  },
};

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

@Injectable()
export class SitesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly entitlements: EntitlementsService,
  ) {}

  async create(
    tenant: TenantContext,
    auth: AuthContext,
    input: CreateSiteInput,
    correlationId: string,
  ) {
    let canonicalOrigin: string;
    try {
      canonicalOrigin = normalizePublicWebsiteOrigin(input.url);
    } catch (error) {
      if (error instanceof NetworkSecurityError) throw this.invalidUrl(error.code);
      throw error;
    }
    try {
      const limits = await this.entitlements.forOrganization(tenant.organizationId);
      return await this.database.client.$transaction(async (transaction) => {
        await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`site-limit:${tenant.organizationId}`}, 0))`;
        const activeSites = await transaction.site.count({
          where: { organizationId: tenant.organizationId, archivedAt: null },
        });
        if (activeSites >= limits.maximumSites) {
          throw new AppException(409, {
            code: 'SITE_LIMIT_EXCEEDED',
            title: 'Site limit reached',
            detail: 'Archive an existing Site or change plan before adding another Site.',
            details: { maximumSites: limits.maximumSites },
          });
        }
        const site = await transaction.site.create({
          data: {
            organizationId: tenant.organizationId,
            name: input.name,
            origin: canonicalOrigin,
            normalizedOrigin: canonicalOrigin,
          },
          select: siteSelection,
        });
        await transaction.auditLog.create({
          data: {
            organizationId: tenant.organizationId,
            actorUserId: auth.userId,
            action: SITE_AUDIT_ACTIONS.created,
            targetType: 'Site',
            targetId: site.id,
            metadata: { origin: canonicalOrigin },
            correlationId,
          },
        });
        return site;
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new AppException(409, {
          code: 'SITE_ORIGIN_EXISTS',
          title: 'Site already exists',
          detail: 'This organization already has a Site for that website origin.',
        });
      }
      throw error;
    }
  }

  async list(tenant: TenantContext) {
    await this.expireStale(tenant.organizationId);
    const issueCountQuery = this.database.client.accessibilityIssue.groupBy({
      by: ['siteId', 'status'],
      orderBy: [{ siteId: 'asc' }, { status: 'asc' }],
      where: { organizationId: tenant.organizationId, site: { archivedAt: null } },
      _count: { _all: true },
    });
    const [sites, issueCounts] = await this.database.client.$transaction([
      this.database.client.site.findMany({
        where: { organizationId: tenant.organizationId, archivedAt: null },
        orderBy: { createdAt: 'desc' },
        select: {
          ...siteSelection,
          scans: {
            where: { organizationId: tenant.organizationId },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: 1,
            select: {
              id: true,
              status: true,
              createdAt: true,
              newIssues: true,
              fixedIssues: true,
              regressedIssues: true,
              pagesCompleted: true,
            },
          },
        },
      }),
      issueCountQuery,
    ]);
    return sites.map(({ scans, ...site }) => ({
      ...site,
      monitoring: {
        latestScan: scans[0] ?? null,
        openIssues:
          issueCounts.find((count) => count.siteId === site.id && count.status === 'open')?._count
            ._all ?? 0,
        regressedIssues:
          issueCounts.find((count) => count.siteId === site.id && count.status === 'regressed')
            ?._count._all ?? 0,
      },
    }));
  }

  async get(tenant: TenantContext, siteId: string) {
    await this.expireStale(tenant.organizationId);
    const site = await this.database.client.site.findFirst({
      where: { id: siteId, organizationId: tenant.organizationId, archivedAt: null },
      select: siteSelection,
    });
    if (!site) throw this.notFound();
    return site;
  }

  async update(
    tenant: TenantContext,
    auth: AuthContext,
    siteId: string,
    input: UpdateSiteInput,
    correlationId: string,
  ) {
    return this.database.client.$transaction(async (transaction) => {
      const result = await transaction.site.updateMany({
        where: { id: siteId, organizationId: tenant.organizationId, archivedAt: null },
        data: { name: input.name },
      });
      if (result.count !== 1) throw this.notFound();
      await transaction.auditLog.create({
        data: {
          organizationId: tenant.organizationId,
          actorUserId: auth.userId,
          action: SITE_AUDIT_ACTIONS.updated,
          targetType: 'Site',
          targetId: siteId,
          metadata: { changedFields: ['name'] },
          correlationId,
        },
      });
      return transaction.site.findFirstOrThrow({
        where: { id: siteId, organizationId: tenant.organizationId, archivedAt: null },
        select: siteSelection,
      });
    });
  }

  async archive(
    tenant: TenantContext,
    auth: AuthContext,
    siteId: string,
    correlationId: string,
  ): Promise<void> {
    await this.database.client.$transaction(async (transaction) => {
      const now = new Date();
      const result = await transaction.site.updateMany({
        where: { id: siteId, organizationId: tenant.organizationId, archivedAt: null },
        data: { archivedAt: now, status: 'archived' },
      });
      if (result.count !== 1) throw this.notFound();
      await transaction.auditLog.create({
        data: {
          organizationId: tenant.organizationId,
          actorUserId: auth.userId,
          action: SITE_AUDIT_ACTIONS.archived,
          targetType: 'Site',
          targetId: siteId,
          correlationId,
        },
      });
    });
  }

  async expireStale(organizationId: string): Promise<void> {
    const now = new Date();
    await this.database.client.$transaction([
      this.database.client.siteVerification.updateMany({
        where: {
          organizationId,
          status: { in: ['pending', 'verified'] },
          expiresAt: { lte: now },
        },
        data: { status: 'expired', failureCode: 'VERIFICATION_EXPIRED' },
      }),
      this.database.client.site.updateMany({
        where: {
          organizationId,
          archivedAt: null,
          status: { in: ['pending_verification', 'active'] },
          verificationExpiresAt: { lte: now },
        },
        data: {
          status: 'pending_verification',
          verifiedAt: null,
          verificationExpiresAt: null,
        },
      }),
    ]);
  }

  notFound(): AppException {
    return new AppException(404, {
      code: 'RESOURCE_NOT_FOUND',
      title: 'Site not found',
      detail: 'The site could not be found.',
    });
  }

  private invalidUrl(reason: string): AppException {
    return new AppException(400, {
      code: 'INVALID_SITE_URL',
      title: 'Invalid website URL',
      detail: 'Enter a public HTTP or HTTPS website origin without credentials.',
      details: { reason },
    });
  }
}
