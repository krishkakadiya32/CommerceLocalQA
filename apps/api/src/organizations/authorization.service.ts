import { MEMBERSHIP_ROLES, type MembershipRole } from '@accesspulse/shared';
import type { DatabaseClient, Prisma } from '@accesspulse/db';
import { Injectable } from '@nestjs/common';

import { AppException } from '../common/app.exception.js';
import type { TenantContext } from '../common/request-context.js';
import { DatabaseService } from '../database/database.service.js';

@Injectable()
export class AuthorizationService {
  constructor(private readonly database: DatabaseService) {}

  async resolveTenant(
    userId: string,
    organizationId: string,
    requiredRoles: readonly MembershipRole[],
  ): Promise<TenantContext> {
    return this.resolveTenantWithClient(
      this.database.client,
      userId,
      organizationId,
      requiredRoles,
    );
  }

  async resolveTenantWithClient(
    client: DatabaseClient | Prisma.TransactionClient,
    userId: string,
    organizationId: string,
    requiredRoles: readonly MembershipRole[],
  ): Promise<TenantContext> {
    const membership = await client.membership.findFirst({
      where: {
        userId,
        organizationId,
        organization: { archivedAt: null },
      },
      select: { id: true, role: true },
    });
    if (!membership) {
      throw new AppException(404, {
        code: 'RESOURCE_NOT_FOUND',
        title: 'Organization not found',
        detail: 'The organization could not be found.',
      });
    }
    if (!MEMBERSHIP_ROLES.includes(membership.role as MembershipRole)) {
      throw this.forbidden();
    }
    const role = membership.role as MembershipRole;
    if (!requiredRoles.includes(role)) throw this.forbidden();
    return { organizationId, membershipId: membership.id, role };
  }

  assertCanManageRole(actorRole: MembershipRole, targetRole: string, nextRole?: string): void {
    if (actorRole === 'member') throw this.forbidden();
    if (actorRole === 'admin' && (targetRole === 'owner' || nextRole === 'owner')) {
      throw this.forbidden();
    }
  }

  forbidden(): AppException {
    return new AppException(403, {
      code: 'FORBIDDEN',
      title: 'Permission denied',
      detail: 'Your organization role does not allow this action.',
    });
  }
}
