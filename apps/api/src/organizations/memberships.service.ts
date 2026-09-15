import type { Prisma } from '@accesspulse/db';
import type {
  AddMembershipInput,
  MembershipRole,
  UpdateMembershipInput,
} from '@accesspulse/shared';
import { Injectable } from '@nestjs/common';

import { AppException } from '../common/app.exception.js';
import type { AuthContext } from '../common/request-context.js';
import { DatabaseService } from '../database/database.service.js';
import { retryTransaction } from '../database/retry-transaction.js';
import { AuthorizationService } from './authorization.service.js';

export interface MembershipListItem {
  id: string;
  role: string;
  createdAt: Date;
  user: { id: string; email: string; displayName: string | null };
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

@Injectable()
export class MembershipsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly authorization: AuthorizationService,
  ) {}

  async list(organizationId: string, auth: AuthContext): Promise<MembershipListItem[]> {
    return this.database.client.$transaction(
      async (transaction) => {
        await this.authorization.resolveTenantWithClient(transaction, auth.userId, organizationId, [
          'owner',
          'admin',
          'member',
        ]);
        return transaction.membership.findMany({
          where: { organizationId, organization: { archivedAt: null } },
          orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
          select: {
            id: true,
            role: true,
            createdAt: true,
            user: { select: { id: true, email: true, displayName: true } },
          },
        });
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async add(
    organizationId: string,
    input: AddMembershipInput,
    auth: AuthContext,
    correlationId: string,
  ) {
    const user = await this.database.client.user.findUnique({
      where: { email: input.email },
      select: { id: true },
    });
    if (!user) {
      throw new AppException(404, {
        code: 'ACCOUNT_NOT_FOUND',
        title: 'Account not found',
        detail: 'No AccessPulse account exists for that email.',
      });
    }
    try {
      return await retryTransaction(() =>
        this.database.client.$transaction(
          async (transaction) => {
            const tenant = await this.authorization.resolveTenantWithClient(
              transaction,
              auth.userId,
              organizationId,
              ['owner', 'admin'],
            );
            this.authorization.assertCanManageRole(tenant.role, 'member', input.role);
            const membership = await transaction.membership.create({
              data: { organizationId, userId: user.id, role: input.role },
              select: {
                id: true,
                role: true,
                createdAt: true,
                user: { select: { id: true, email: true, displayName: true } },
              },
            });
            await transaction.auditLog.create({
              data: {
                organizationId,
                actorUserId: auth.userId,
                action: 'membership.created',
                targetType: 'Membership',
                targetId: membership.id,
                metadata: { userId: user.id, role: input.role },
                correlationId,
              },
            });
            return membership;
          },
          { isolationLevel: 'Serializable' },
        ),
      );
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new AppException(409, {
          code: 'MEMBERSHIP_EXISTS',
          title: 'Membership already exists',
          detail: 'That user already belongs to this organization.',
        });
      }
      throw error;
    }
  }

  async updateRole(
    organizationId: string,
    membershipId: string,
    input: UpdateMembershipInput,
    auth: AuthContext,
    correlationId: string,
  ) {
    return retryTransaction(() =>
      this.database.client.$transaction(
        async (transaction) => {
          const tenant = await this.authorization.resolveTenantWithClient(
            transaction,
            auth.userId,
            organizationId,
            ['owner', 'admin'],
          );
          const target = await transaction.membership.findFirst({
            where: { id: membershipId, organizationId },
            select: { id: true, userId: true, role: true },
          });
          if (!target) throw this.notFound();
          this.authorization.assertCanManageRole(tenant.role, target.role, input.role);
          await this.assertOwnerContinuity(organizationId, target.role, input.role, transaction);

          const updated = await transaction.membership.update({
            where: { id: target.id },
            data: { role: input.role },
            select: {
              id: true,
              role: true,
              updatedAt: true,
              user: { select: { id: true, email: true, displayName: true } },
            },
          });
          await transaction.auditLog.create({
            data: {
              organizationId,
              actorUserId: auth.userId,
              action: 'membership.role_changed',
              targetType: 'Membership',
              targetId: target.id,
              metadata: { userId: target.userId, previousRole: target.role, nextRole: input.role },
              correlationId,
            },
          });
          return updated;
        },
        { isolationLevel: 'Serializable' },
      ),
    );
  }

  async remove(
    organizationId: string,
    membershipId: string,
    auth: AuthContext,
    correlationId: string,
  ): Promise<void> {
    await retryTransaction(() =>
      this.database.client.$transaction(
        async (transaction) => {
          const tenant = await this.authorization.resolveTenantWithClient(
            transaction,
            auth.userId,
            organizationId,
            ['owner', 'admin'],
          );
          const target = await transaction.membership.findFirst({
            where: { id: membershipId, organizationId },
            select: { id: true, userId: true, role: true },
          });
          if (!target) throw this.notFound();
          this.authorization.assertCanManageRole(tenant.role, target.role);
          await this.assertOwnerContinuity(organizationId, target.role, undefined, transaction);
          await transaction.auditLog.create({
            data: {
              organizationId,
              actorUserId: auth.userId,
              action: 'membership.removed',
              targetType: 'Membership',
              targetId: target.id,
              metadata: { userId: target.userId, previousRole: target.role },
              correlationId,
            },
          });
          await transaction.membership.delete({ where: { id: target.id } });
          await transaction.session.updateMany({
            where: { userId: target.userId, activeOrganizationId: organizationId },
            data: { activeOrganizationId: null },
          });
        },
        { isolationLevel: 'Serializable' },
      ),
    );
  }

  private async assertOwnerContinuity(
    organizationId: string,
    currentRole: string,
    nextRole: MembershipRole | undefined,
    transaction: Prisma.TransactionClient,
  ): Promise<void> {
    if (currentRole !== 'owner' || nextRole === 'owner') return;
    const owners = await transaction.membership.count({ where: { organizationId, role: 'owner' } });
    if (owners <= 1) {
      throw new AppException(409, {
        code: 'LAST_OWNER_REQUIRED',
        title: 'Organization requires an owner',
        detail: 'Promote another member to owner before changing the final owner.',
      });
    }
  }

  private notFound(): AppException {
    return new AppException(404, {
      code: 'RESOURCE_NOT_FOUND',
      title: 'Membership not found',
      detail: 'The membership could not be found.',
    });
  }
}
