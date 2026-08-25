import {
  ISSUE_AUDIT_ACTIONS,
  type IssueQueryInput,
  type UpdateIssueInput,
} from '@accesspulse/shared';
import type { Prisma } from '@accesspulse/db';
import { Injectable } from '@nestjs/common';

import { AppException } from '../common/app.exception.js';
import type { AuthContext, TenantContext } from '../common/request-context.js';
import { DatabaseService } from '../database/database.service.js';

const issueSelection = {
  id: true,
  siteId: true,
  fingerprintVersion: true,
  normalizedRoute: true,
  axeRuleId: true,
  impact: true,
  title: true,
  description: true,
  helpUrl: true,
  axeTags: true,
  status: true,
  ignoredReason: true,
  firstSeenAt: true,
  lastSeenAt: true,
  fixedAt: true,
  regressedAt: true,
  ignoredAt: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { occurrences: true } },
};

@Injectable()
export class IssuesService {
  constructor(private readonly database: DatabaseService) {}

  async list(tenant: TenantContext, siteId: string, query: IssueQueryInput) {
    const site = await this.database.client.site.findFirst({
      where: { id: siteId, organizationId: tenant.organizationId, archivedAt: null },
      select: { id: true },
    });
    if (!site) throw this.notFound('Site');
    const where: Prisma.AccessibilityIssueWhereInput = {
      organizationId: tenant.organizationId,
      siteId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.impact ? { impact: query.impact } : {}),
      ...(query.rule ? { axeRuleId: query.rule } : {}),
      ...(query.route ? { normalizedRoute: query.route } : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: 'insensitive' as const } },
              { axeRuleId: { contains: query.search, mode: 'insensitive' as const } },
              { normalizedRoute: { contains: query.search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const orderField = {
      lastSeen: 'lastSeenAt',
      firstSeen: 'firstSeenAt',
      impact: 'impact',
      status: 'status',
      route: 'normalizedRoute',
      rule: 'axeRuleId',
    }[query.sort];
    const [items, total] = await this.database.client.$transaction([
      this.database.client.accessibilityIssue.findMany({
        where,
        orderBy: [{ [orderField]: query.direction }, { id: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        select: issueSelection,
      }),
      this.database.client.accessibilityIssue.count({ where }),
    ]);
    return { items, page: query.page, limit: query.limit, total };
  }

  async get(tenant: TenantContext, issueId: string) {
    const issue = await this.database.client.accessibilityIssue.findFirst({
      where: { id: issueId, organizationId: tenant.organizationId },
      select: {
        ...issueSelection,
        occurrences: {
          orderBy: { createdAt: 'desc' as const },
          take: 50,
          select: {
            id: true,
            scanId: true,
            scannedPageId: true,
            impact: true,
            stableLocator: true,
            summary: true,
            htmlSnippet: true,
            evidenceHash: true,
            axeTarget: true,
            createdAt: true,
            scannedPage: {
              select: {
                finalUrl: true,
                normalizedRoute: true,
                artifacts: {
                  where: { status: 'available', deletedAt: null },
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
            scan: {
              select: {
                status: true,
                createdAt: true,
                finishedAt: true,
                coverageComplete: true,
              },
            },
          },
        },
      },
    });
    if (!issue) throw this.notFound('Issue');
    return issue;
  }

  async update(
    tenant: TenantContext,
    auth: AuthContext,
    issueId: string,
    input: UpdateIssueInput,
    correlationId: string,
  ) {
    await this.database.client.$transaction(async (transaction) => {
      const issue = await transaction.accessibilityIssue.findFirst({
        where: { id: issueId, organizationId: tenant.organizationId },
        select: { id: true, status: true, ignoredPreviousStatus: true },
      });
      if (!issue) throw this.notFound('Issue');
      const now = new Date();
      if (input.action === 'ignore') {
        await transaction.accessibilityIssue.update({
          where: { id: issue.id },
          data: {
            status: 'ignored',
            ignoredPreviousStatus:
              issue.status === 'ignored'
                ? (issue.ignoredPreviousStatus ?? 'open')
                : ['fixed', 'regressed', 'needs_manual_review'].includes(issue.status)
                  ? issue.status
                  : 'open',
            ignoredReason: input.reason ?? null,
            ...(issue.status === 'ignored' ? {} : { ignoredAt: now }),
          },
        });
        if (issue.status !== 'ignored') {
          await this.audit(
            transaction,
            tenant,
            auth,
            issueId,
            ISSUE_AUDIT_ACTIONS.ignored,
            correlationId,
          );
        }
      } else if (issue.status === 'ignored') {
        const restored = issue.ignoredPreviousStatus ?? 'open';
        await transaction.accessibilityIssue.update({
          where: { id: issue.id },
          data: {
            status: restored,
            ignoredPreviousStatus: null,
            ignoredReason: null,
            ignoredAt: null,
          },
        });
        await this.audit(
          transaction,
          tenant,
          auth,
          issueId,
          ISSUE_AUDIT_ACTIONS.unignored,
          correlationId,
        );
      }
    });
    return this.get(tenant, issueId);
  }

  private audit(
    transaction: Prisma.TransactionClient,
    tenant: TenantContext,
    auth: AuthContext,
    issueId: string,
    action: string,
    correlationId: string,
  ) {
    return transaction.auditLog.create({
      data: {
        organizationId: tenant.organizationId,
        actorUserId: auth.userId,
        action,
        targetType: 'AccessibilityIssue',
        targetId: issueId,
        correlationId,
      },
    });
  }

  private notFound(resource: string) {
    return new AppException(404, {
      code: 'RESOURCE_NOT_FOUND',
      title: `${resource} not found`,
      detail: `The ${resource.toLowerCase()} could not be found.`,
    });
  }
}
