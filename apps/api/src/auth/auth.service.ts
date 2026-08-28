import type { SignInInput, SignUpInput } from '@accesspulse/shared';
import { Injectable } from '@nestjs/common';

import { AppException } from '../common/app.exception.js';
import type { AuthContext } from '../common/request-context.js';
import { DatabaseService } from '../database/database.service.js';
import { PasswordHasherService } from './password-hasher.service.js';
import { SessionService } from './session.service.js';
import { AccountSecurityService } from './account-security.service.js';
import { APP_ENVIRONMENT, type AppEnvironment } from '../config.js';
import { Inject } from '@nestjs/common';

interface AuthResult {
  token: string;
  user: {
    id: string;
    email: string;
    displayName: string | null;
    emailVerifiedAt: Date | null;
    emailVerificationRequired: boolean;
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

@Injectable()
export class AuthService {
  private readonly dummyHash: Promise<string>;

  constructor(
    private readonly database: DatabaseService,
    private readonly passwordHasher: PasswordHasherService,
    private readonly sessions: SessionService,
    private readonly accountSecurity: AccountSecurityService,
    @Inject(APP_ENVIRONMENT) private readonly environment: AppEnvironment,
  ) {
    this.dummyHash = this.passwordHasher.hash('AccessPulse timing-only password');
  }

  async signUp(input: SignUpInput): Promise<AuthResult> {
    const passwordHash = await this.passwordHasher.hash(input.password);
    try {
      const user = await this.database.client.user.create({
        data: {
          email: input.email,
          passwordHash,
          displayName: input.displayName ?? null,
          emailVerificationRequired: this.environment.AUTH_REQUIRE_EMAIL_VERIFICATION,
        },
        select: {
          id: true,
          email: true,
          displayName: true,
          emailVerifiedAt: true,
          emailVerificationRequired: true,
        },
      });
      const session = await this.sessions.create(user.id);
      if (user.emailVerificationRequired) {
        await this.accountSecurity.requestInitialEmailVerification(user.id, user.email);
      }
      return { token: session.token, user };
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new AppException(409, {
          code: 'ACCOUNT_DETAILS_UNAVAILABLE',
          title: 'Account details unavailable',
          detail: 'Those account details cannot be used.',
        });
      }
      throw error;
    }
  }

  async signIn(input: SignInInput): Promise<AuthResult> {
    const user = await this.database.client.user.findUnique({
      where: { email: input.email },
      select: {
        id: true,
        email: true,
        displayName: true,
        passwordHash: true,
        emailVerifiedAt: true,
        emailVerificationRequired: true,
      },
    });
    const valid = await this.passwordHasher.verify(
      input.password,
      user?.passwordHash ?? (await this.dummyHash),
    );
    if (!user || !valid) {
      throw new AppException(401, {
        code: 'INVALID_CREDENTIALS',
        title: 'Sign in failed',
        detail: 'The email or password is incorrect.',
      });
    }
    const session = await this.sessions.create(user.id);
    return {
      token: session.token,
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        emailVerifiedAt: user.emailVerifiedAt,
        emailVerificationRequired: user.emailVerificationRequired,
      },
    };
  }

  async getSession(auth: AuthContext) {
    const organizations = await this.database.client.membership.findMany({
      where: { userId: auth.userId, organization: { archivedAt: null } },
      orderBy: { organization: { name: 'asc' } },
      select: {
        role: true,
        organization: { select: { id: true, name: true, slug: true } },
      },
    });
    const activeOrganizationId = organizations.some(
      ({ organization }) => organization.id === auth.activeOrganizationId,
    )
      ? auth.activeOrganizationId
      : null;
    return {
      user: {
        id: auth.userId,
        email: auth.email,
        displayName: auth.displayName,
        emailVerifiedAt: auth.emailVerifiedAt,
        emailVerificationRequired: auth.emailVerificationRequired,
      },
      activeOrganizationId,
      organizations,
    };
  }

  async switchOrganization(
    auth: AuthContext,
    organizationId: string,
    correlationId: string,
  ): Promise<void> {
    const membership = await this.database.client.membership.findFirst({
      where: { userId: auth.userId, organizationId, organization: { archivedAt: null } },
      select: { id: true },
    });
    if (!membership) {
      throw new AppException(404, {
        code: 'RESOURCE_NOT_FOUND',
        title: 'Organization not found',
        detail: 'The organization could not be found.',
      });
    }
    await this.database.client.$transaction([
      this.database.client.session.updateMany({
        where: { id: auth.sessionId, userId: auth.userId, revokedAt: null },
        data: { activeOrganizationId: organizationId },
      }),
      this.database.client.auditLog.create({
        data: {
          organizationId,
          actorUserId: auth.userId,
          action: 'session.active_organization_changed',
          targetType: 'Session',
          targetId: auth.sessionId,
          correlationId,
        },
      }),
    ]);
  }

  async logout(auth: AuthContext, correlationId: string): Promise<void> {
    const auditableOrganization = auth.activeOrganizationId
      ? await this.database.client.membership.findFirst({
          where: { userId: auth.userId, organizationId: auth.activeOrganizationId },
          select: { organizationId: true },
        })
      : null;
    await this.database.client.$transaction(async (transaction) => {
      await transaction.session.updateMany({
        where: { id: auth.sessionId, userId: auth.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (auditableOrganization) {
        await transaction.auditLog.create({
          data: {
            organizationId: auditableOrganization.organizationId,
            actorUserId: auth.userId,
            action: 'session.logged_out',
            targetType: 'Session',
            targetId: auth.sessionId,
            correlationId,
          },
        });
      }
    });
  }
}
