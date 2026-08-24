import { Injectable } from '@nestjs/common';

import { AppException } from '../common/app.exception.js';
import type { TenantContext } from '../common/request-context.js';
import { DatabaseService } from '../database/database.service.js';
import { ManualChecksService } from '../manual-checks/manual-checks.service.js';

const recentScanSelection = {
  id: true,
  siteId: true,
  status: true,
  createdAt: true,
  startedAt: true,
  finishedAt: true,
  coverageComplete: true,
  pagesDiscovered: true,
  pagesCompleted: true,
  pagesFailed: true,
  newIssues: true,
  fixedIssues: true,
  regressedIssues: true,
  partialReason: true,
  errorCode: true,
  site: { select: { id: true, name: true } },
  _count: { select: { occurrences: true } },
};

@Injectable()
export class DashboardsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly manualChecks: ManualChecksService,
  ) {}

  async organization(tenant: TenantContext) {
    const organization = await this.database.client.organization.findFirst({
      where: { id: tenant.organizationId, archivedAt: null },
      select: { id: true, name: true, slug: true, createdAt: true },
    });
    if (!organization) throw this.notFound('Organization');
    const now = new Date();
    const recentSince = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1_000);
    const [
      activeSites,
      verifiedSites,
      activeScans,
      openIssues,
      regressedIssues,
      fixedIssues,
      ignoredIssues,
      sitesWithRegressions,
      recentFailures,
      recentPartialScans,
      recentScans,
    ] = await Promise.all([
      this.database.client.site.count({
        where: { organizationId: tenant.organizationId, archivedAt: null },
      }),
      this.database.client.site.count({
        where: {
          organizationId: tenant.organizationId,
          archivedAt: null,
          status: 'active',
          verificationExpiresAt: { gt: now },
        },
      }),
      this.database.client.scan.count({
        where: { organizationId: tenant.organizationId, status: { in: ['queued', 'running'] } },
      }),
      this.issueCount(tenant.organizationId, 'open'),
      this.issueCount(tenant.organizationId, 'regressed'),
      this.issueCount(tenant.organizationId, 'fixed'),
      this.issueCount(tenant.organizationId, 'ignored'),
      this.database.client.site.count({
        where: {
          organizationId: tenant.organizationId,
          archivedAt: null,
          issues: { some: { status: 'regressed' } },
        },
      }),
      this.database.client.scan.count({
        where: {
          organizationId: tenant.organizationId,
          status: 'failed',
          createdAt: { gte: recentSince },
        },
      }),
      this.database.client.scan.count({
        where: {
          organizationId: tenant.organizationId,
          status: 'partial',
          createdAt: { gte: recentSince },
        },
      }),
      this.database.client.scan.findMany({
        where: { organizationId: tenant.organizationId },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: recentScanSelection,
      }),
    ]);
    return {
      organization,
      sites: {
        active: activeSites,
        verified: verifiedSites,
        unverified: activeSites - verifiedSites,
      },
      scans: { active: activeScans, recentFailures, recentPartial: recentPartialScans },
      issues: {
        open: openIssues,
        regressed: regressedIssues,
        fixed: fixedIssues,
        ignored: ignoredIssues,
      },
      sitesWithRegressions,
      recentScans,
      recentWindowDays: 30,
    };
  }

  async site(tenant: TenantContext, siteId: string) {
    const site = await this.database.client.site.findFirst({
      where: { id: siteId, organizationId: tenant.organizationId, archivedAt: null },
      select: {
        id: true,
        name: true,
        origin: true,
        status: true,
        verifiedAt: true,
        verificationExpiresAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    if (!site) throw this.notFound('Site');
    await this.manualChecks.ensure(tenant, siteId);
    const [latestScan, issueGroups, manualGroups] = await Promise.all([
      this.database.client.scan.findFirst({
        where: { organizationId: tenant.organizationId, siteId },
        orderBy: { createdAt: 'desc' },
        select: recentScanSelection,
      }),
      this.database.client.accessibilityIssue.groupBy({
        by: ['status'],
        where: { organizationId: tenant.organizationId, siteId },
        _count: { _all: true },
      }),
      this.database.client.manualCheck.groupBy({
        by: ['status'],
        where: { organizationId: tenant.organizationId, siteId },
        _count: { _all: true },
      }),
    ]);
    const issueCounts = Object.fromEntries(issueGroups.map((row) => [row.status, row._count._all]));
    const manualCounts = Object.fromEntries(
      manualGroups.map((row) => [row.status, row._count._all]),
    );
    const manualTotal = Object.values(manualCounts).reduce((total, count) => total + count, 0);
    const notStarted = manualCounts.not_started ?? 0;
    return {
      site,
      latestScan,
      issues: {
        open: issueCounts.open ?? 0,
        regressed: issueCounts.regressed ?? 0,
        fixed: issueCounts.fixed ?? 0,
        ignored: issueCounts.ignored ?? 0,
      },
      manualReview: {
        total: manualTotal,
        reviewed: manualTotal - notStarted,
        byStatus: manualCounts,
      },
    };
  }

  private issueCount(organizationId: string, status: 'open' | 'regressed' | 'fixed' | 'ignored') {
    return this.database.client.accessibilityIssue.count({ where: { organizationId, status } });
  }

  private notFound(resource: string) {
    return new AppException(404, {
      code: 'RESOURCE_NOT_FOUND',
      title: `${resource} not found`,
      detail: `The ${resource.toLowerCase()} could not be found.`,
    });
  }
}
