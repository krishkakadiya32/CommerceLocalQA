import { randomBytes } from 'node:crypto';
import type { CreateOrganizationInput, UpdateOrganizationInput } from '@accesspulse/shared';
import { Injectable } from '@nestjs/common';

import { AppException } from '../common/app.exception.js';
import type { AuthContext } from '../common/request-context.js';
import { DatabaseService } from '../database/database.service.js';

export interface OrganizationMembershipSummary {
  id: string;
  role: string;
  organization: {
    id: string;
    name: string;
    slug: string;
    createdAt: Date;
    updatedAt: Date;
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

function slugFromName(name: string): string {
  const normalized = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 50);
  return normalized || 'organization';
}

@Injectable()
export class OrganizationsService {
  constructor(private readonly database: DatabaseService) {}

  async create(input: CreateOrganizationInput, auth: AuthContext, correlationId: string) {
    const slug = input.slug ?? `${slugFromName(input.name)}-${randomBytes(3).toString('hex')}`;
    try {
      return await this.database.client.$transaction(async (transaction) => {
        const organization = await transaction.organization.create({
          data: { name: input.name, slug },
          select: { id: true, name: true, slug: true, createdAt: true },
        });
        await transaction.membership.create({
          data: { organizationId: organization.id, userId: auth.userId, role: 'owner' },
        });
        await transaction.session.updateMany({
          where: { id: auth.sessionId, userId: auth.userId, revokedAt: null },
          data: { activeOrganizationId: organization.id },
        });
        await transaction.auditLog.create({
          data: {
            organizationId: organization.id,
            actorUserId: auth.userId,
            action: 'organization.created',
            targetType: 'Organization',
            targetId: organization.id,
            metadata: { ownerMembershipCreated: true },
            correlationId,
          },
        });
        return { ...organization, role: 'owner' as const };
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new AppException(409, {
          code: 'ORGANIZATION_SLUG_EXISTS',
          title: 'Organization URL unavailable',
          detail: 'Choose a different organization slug.',
        });
      }
      throw error;
    }
  }

  async list(userId: string): Promise<OrganizationMembershipSummary[]> {
    return this.database.client.membership.findMany({
      where: { userId, organization: { archivedAt: null } },
      orderBy: { organization: { name: 'asc' } },
      select: {
        id: true,
        role: true,
        organization: {
          select: { id: true, name: true, slug: true, createdAt: true, updatedAt: true },
        },
      },
    });
  }

  async getDashboard(organizationId: string, userId: string) {
    const organization = await this.database.client.organization.findFirst({
      where: {
        id: organizationId,
        archivedAt: null,
        memberships: { some: { userId } },
      },
      select: {
        id: true,
        name: true,
        slug: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { memberships: true, sites: true, scans: true } },
      },
    });
    if (!organization) throw this.notFound();
    return organization;
  }

  async update(
    organizationId: string,
    input: UpdateOrganizationInput,
    auth: AuthContext,
    correlationId: string,
  ) {
    return this.database.client.$transaction(async (transaction) => {
      const result = await transaction.organization.updateMany({
        where: {
          id: organizationId,
          archivedAt: null,
          memberships: { some: { userId: auth.userId, role: { in: ['owner', 'admin'] } } },
        },
        data: { name: input.name },
      });
      if (result.count !== 1) throw this.notFound();
      await transaction.auditLog.create({
        data: {
          organizationId,
          actorUserId: auth.userId,
          action: 'organization.updated',
          targetType: 'Organization',
          targetId: organizationId,
          metadata: { changedFields: ['name'] },
          correlationId,
        },
      });
      return transaction.organization.findFirstOrThrow({
        where: {
          id: organizationId,
          archivedAt: null,
          memberships: { some: { userId: auth.userId, role: 'owner' } },
        },
        select: { id: true, name: true, slug: true, updatedAt: true },
      });
    });
  }

  async archive(organizationId: string, auth: AuthContext, correlationId: string): Promise<void> {
    await this.database.client.$transaction(async (transaction) => {
      const result = await transaction.organization.updateMany({
        where: { id: organizationId, archivedAt: null },
        data: { archivedAt: new Date() },
      });
      if (result.count !== 1) throw this.notFound();
      await transaction.auditLog.create({
        data: {
          organizationId,
          actorUserId: auth.userId,
          action: 'organization.archived',
          targetType: 'Organization',
          targetId: organizationId,
          correlationId,
        },
      });
      await transaction.session.updateMany({
        where: { activeOrganizationId: organizationId },
        data: { activeOrganizationId: null },
      });
    });
  }

  private notFound(): AppException {
    return new AppException(404, {
      code: 'RESOURCE_NOT_FOUND',
      title: 'Organization not found',
      detail: 'The organization could not be found.',
    });
  }
}
