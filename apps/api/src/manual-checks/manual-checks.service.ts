import {
  MANUAL_CHECKLIST,
  MANUAL_CHECKLIST_VERSION,
  MANUAL_CHECK_AUDIT_ACTIONS,
  type UpdateManualCheckInput,
} from '@accesspulse/shared';
import { Injectable } from '@nestjs/common';

import { AppException } from '../common/app.exception.js';
import type { AuthContext, TenantContext } from '../common/request-context.js';
import { DatabaseService } from '../database/database.service.js';

const manualCheckSelection = {
  id: true,
  siteId: true,
  checkKey: true,
  checklistVersion: true,
  category: true,
  title: true,
  guidance: true,
  status: true,
  notes: true,
  reviewedAt: true,
  createdAt: true,
  updatedAt: true,
  assignee: { select: { id: true, displayName: true } },
};

@Injectable()
export class ManualChecksService {
  constructor(private readonly database: DatabaseService) {}

  async ensure(tenant: TenantContext, siteId: string): Promise<void> {
    const site = await this.database.client.site.findFirst({
      where: { id: siteId, organizationId: tenant.organizationId, archivedAt: null },
      select: { id: true },
    });
    if (!site) throw this.notFound('Site');
    await this.database.client.manualCheck.createMany({
      data: MANUAL_CHECKLIST.map((definition) => ({
        organizationId: tenant.organizationId,
        siteId,
        checkKey: `v${MANUAL_CHECKLIST_VERSION}.${definition.key}`,
        checklistVersion: MANUAL_CHECKLIST_VERSION,
        category: definition.category,
        title: definition.title,
        guidance: definition.guidance,
      })),
      skipDuplicates: true,
    });
  }

  async list(tenant: TenantContext, siteId: string) {
    await this.ensure(tenant, siteId);
    const checks = await this.database.client.manualCheck.findMany({
      where: { organizationId: tenant.organizationId, siteId },
      orderBy: [{ category: 'asc' }, { checkKey: 'asc' }],
      select: manualCheckSelection,
    });
    const reviewed = checks.filter(({ status }) => status !== 'not_started').length;
    return {
      checklistVersion: MANUAL_CHECKLIST_VERSION,
      total: checks.length,
      reviewed,
      checks,
    };
  }

  async update(
    tenant: TenantContext,
    auth: AuthContext,
    manualCheckId: string,
    input: UpdateManualCheckInput,
    correlationId: string,
  ) {
    await this.database.client.$transaction(async (transaction) => {
      const check = await transaction.manualCheck.findFirst({
        where: {
          id: manualCheckId,
          organizationId: tenant.organizationId,
          site: { archivedAt: null },
        },
        select: { id: true, siteId: true, checklistVersion: true, category: true },
      });
      if (!check) throw this.notFound('Manual check');
      const reset = input.status === 'not_started';
      await transaction.manualCheck.update({
        where: { id: check.id },
        data: {
          status: input.status,
          ...(reset
            ? { notes: null, assigneeId: null, reviewedAt: null }
            : {
                ...(input.notes === undefined ? {} : { notes: input.notes || null }),
                assigneeId: auth.userId,
                reviewedAt: new Date(),
              }),
        },
      });
      await transaction.auditLog.create({
        data: {
          organizationId: tenant.organizationId,
          actorUserId: auth.userId,
          action: MANUAL_CHECK_AUDIT_ACTIONS.updated,
          targetType: 'ManualCheck',
          targetId: check.id,
          metadata: {
            siteId: check.siteId,
            status: input.status,
            checklistVersion: check.checklistVersion,
            category: check.category,
          },
          correlationId,
        },
      });
    });
    const check = await this.database.client.manualCheck.findFirst({
      where: { id: manualCheckId, organizationId: tenant.organizationId },
      select: manualCheckSelection,
    });
    if (!check) throw this.notFound('Manual check');
    return check;
  }

  private notFound(resource: string) {
    return new AppException(404, {
      code: 'RESOURCE_NOT_FOUND',
      title: `${resource} not found`,
      detail: `The ${resource.toLowerCase()} could not be found.`,
    });
  }
}
