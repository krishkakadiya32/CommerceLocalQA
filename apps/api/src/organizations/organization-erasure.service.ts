import { ORGANIZATION_ERASURE_AUDIT_ACTIONS } from '@accesspulse/shared';
import { STORAGE_FAILURE_CODES, type ArtifactStorage } from '@accesspulse/storage';
import { Inject, Injectable } from '@nestjs/common';

import { ARTIFACT_STORAGE } from '../artifacts/artifact-storage.provider.js';
import { AppException } from '../common/app.exception.js';
import type { AuthContext, TenantContext } from '../common/request-context.js';
import { DatabaseService } from '../database/database.service.js';

@Injectable()
export class OrganizationErasureService {
  constructor(
    private readonly database: DatabaseService,
    @Inject(ARTIFACT_STORAGE) private readonly storage: ArtifactStorage,
  ) {}

  async erase(tenant: TenantContext, auth: AuthContext, correlationId: string) {
    const organization = await this.database.client.organization.findFirst({
      where: {
        id: tenant.organizationId,
        erasedAt: null,
        memberships: { some: { userId: auth.userId, role: 'owner' } },
      },
      select: { id: true, erasureRequestedAt: true },
    });
    if (!organization) throw this.notFound();
    const activeScans = await this.database.client.scan.count({
      where: { organizationId: organization.id, status: { in: ['queued', 'running'] } },
    });
    if (activeScans > 0) {
      throw new AppException(409, {
        code: 'ORGANIZATION_ERASURE_ACTIVE_SCANS',
        title: 'Scans must finish first',
        detail: 'Cancel or wait for active scans before erasing this organization.',
      });
    }
    if (!organization.erasureRequestedAt) {
      await this.database.client.$transaction([
        this.database.client.organization.update({
          where: { id: organization.id },
          data: { erasureRequestedAt: new Date() },
        }),
        this.database.client.auditLog.create({
          data: {
            organizationId: organization.id,
            actorUserId: auth.userId,
            action: ORGANIZATION_ERASURE_AUDIT_ACTIONS.requested,
            targetType: 'Organization',
            targetId: organization.id,
            correlationId,
          },
        }),
      ]);
    }
    let artifactsDeleted = 0;
    while (true) {
      const artifacts = await this.database.client.evidenceArtifact.findMany({
        where: { organizationId: organization.id, status: { not: 'deleted' } },
        select: { id: true, objectKey: true },
        orderBy: { id: 'asc' },
        take: 250,
      });
      if (artifacts.length === 0) break;
      try {
        for (const artifact of artifacts) await this.storage.deleteObject(artifact.objectKey);
        await this.database.client.evidenceArtifact.updateMany({
          where: {
            organizationId: organization.id,
            id: { in: artifacts.map(({ id }) => id) },
          },
          data: { status: 'deleted', deletedAt: new Date(), failureCode: null },
        });
        artifactsDeleted += artifacts.length;
      } catch {
        throw new AppException(503, {
          code: STORAGE_FAILURE_CODES.deleteFailed,
          title: 'Organization erasure delayed',
          detail:
            'Stored evidence could not be removed yet. The erasure request can be retried safely.',
        });
      }
    }
    const erasedAt = new Date();
    await this.database.client.$transaction(async (transaction) => {
      await transaction.session.updateMany({
        where: { activeOrganizationId: organization.id },
        data: { activeOrganizationId: null },
      });
      await transaction.site.deleteMany({ where: { organizationId: organization.id } });
      await transaction.subscription.deleteMany({ where: { organizationId: organization.id } });
      await transaction.auditLog.deleteMany({
        where: {
          organizationId: organization.id,
          action: { notIn: Object.values(ORGANIZATION_ERASURE_AUDIT_ACTIONS) },
        },
      });
      await transaction.auditLog.create({
        data: {
          organizationId: organization.id,
          actorUserId: auth.userId,
          action: ORGANIZATION_ERASURE_AUDIT_ACTIONS.completed,
          targetType: 'Organization',
          targetId: organization.id,
          metadata: { artifactsDeleted },
          correlationId,
        },
      });
      await transaction.membership.deleteMany({ where: { organizationId: organization.id } });
      await transaction.organization.update({
        where: { id: organization.id },
        data: {
          name: 'Erased organization',
          slug: `erased-${organization.id}`,
          archivedAt: erasedAt,
          erasedAt,
        },
      });
    });
    return { status: 'completed' as const, erasedAt };
  }

  private notFound(): AppException {
    return new AppException(404, {
      code: 'RESOURCE_NOT_FOUND',
      title: 'Organization not found',
      detail: 'The organization could not be found.',
    });
  }
}
