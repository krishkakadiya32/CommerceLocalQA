import { createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';

import type {
  ChangeEmailInput,
  ChangePasswordInput,
  RequestPhoneVerificationInput,
  ResetPasswordInput,
  UpdateProfileInput,
  VerifyEmailInput,
  VerifyPhoneInput,
} from '@accesspulse/shared';
import { Inject, Injectable } from '@nestjs/common';

import { AppException } from '../common/app.exception.js';
import type { AuthContext } from '../common/request-context.js';
import { APP_ENVIRONMENT, type AppEnvironment } from '../config.js';
import { DatabaseService } from '../database/database.service.js';
import { EMAIL_SENDER, SMS_SENDER, type EmailSender, type SmsSender } from './delivery.provider.js';
import { PasswordHasherService } from './password-hasher.service.js';

type Purpose = 'email_verify' | 'email_change' | 'phone_verify' | 'phone_change' | 'password_reset';

function accountEmailText(input: {
  heading: string;
  introduction: string;
  action: string;
  url: string;
  expiresInMinutes: number;
  unsolicitedRequestGuidance: string;
}): string {
  return [
    'AccessPulse',
    '',
    input.heading,
    '',
    input.introduction,
    '',
    `${input.action}:`,
    input.url,
    '',
    `This secure, single-use link expires in ${input.expiresInMinutes} minutes.`,
    input.unsolicitedRequestGuidance,
    '',
    'Track issues. Verify fixes. Keep humans in the loop.',
    'AccessPulse automated testing finds only a subset of accessibility issues; knowledgeable human evaluation remains necessary.',
  ].join('\n');
}

@Injectable()
export class AccountSecurityService {
  constructor(
    private readonly database: DatabaseService,
    private readonly passwords: PasswordHasherService,
    @Inject(APP_ENVIRONMENT) private readonly env: AppEnvironment,
    @Inject(EMAIL_SENDER) private readonly emailSender: EmailSender,
    @Inject(SMS_SENDER) private readonly smsSender: SmsSender,
  ) {}

  async requestInitialEmailVerification(userId: string, email: string): Promise<void> {
    const issued = await this.issueChallenge(
      userId,
      'email_verify',
      email,
      1,
      this.env.EMAIL_VERIFICATION_TTL_MINUTES,
    );
    try {
      const url = new URL('/app', this.env.WEB_ORIGIN);
      url.searchParams.set('action', 'verify-email');
      url.searchParams.set('challenge', issued.id);
      url.searchParams.set('token', issued.secret);
      await this.emailSender.send({
        to: email,
        subject: 'Verify your email for AccessPulse',
        text: accountEmailText({
          heading: 'Verify your email address',
          introduction:
            'Confirm this address to protect your account and begin using your AccessPulse workspace.',
          action: 'Verify email',
          url: url.href,
          expiresInMinutes: this.env.EMAIL_VERIFICATION_TTL_MINUTES,
          unsolicitedRequestGuidance:
            'If you did not create an AccessPulse account, you can safely ignore this email.',
        }),
      });
      await this.audit(userId, 'account.email_verification_requested', 'User', userId);
    } catch (error) {
      await this.invalidate(issued.id);
      throw error;
    }
  }

  async resendEmail(auth: AuthContext): Promise<{ cooldownSeconds: number }> {
    if (auth.emailVerifiedAt) return { cooldownSeconds: 0 };
    await this.enforceCooldown(auth.userId, 'email_verify');
    await this.requestInitialEmailVerification(auth.userId, auth.email);
    return { cooldownSeconds: this.env.AUTH_RESEND_COOLDOWN_SECONDS };
  }

  async verifyEmail(input: VerifyEmailInput): Promise<{ purpose: string; verified: true }> {
    const challenge = await this.readChallenge(input.challengeId, ['email_verify', 'email_change']);
    this.assertSecret(challenge.secretDigest, input.challengeId, challenge.purpose, input.token);
    const now = new Date();
    await this.database.client
      .$transaction(async (tx) => {
        const claimed = await tx.authChallenge.updateMany({
          where: {
            id: challenge.id,
            consumedAt: null,
            invalidatedAt: null,
            expiresAt: { gt: now },
          },
          data: { consumedAt: now },
        });
        if (claimed.count !== 1) throw invalidChallenge();
        if (challenge.purpose === 'email_change') {
          if (!challenge.targetValue) throw invalidChallenge();
          await tx.user.update({
            where: { id: challenge.userId },
            data: {
              email: challenge.targetValue,
              emailVerifiedAt: now,
              emailVerificationRequired: true,
            },
          });
          await tx.session.updateMany({
            where: { userId: challenge.userId, revokedAt: null },
            data: { revokedAt: now },
          });
        } else {
          await tx.user.update({ where: { id: challenge.userId }, data: { emailVerifiedAt: now } });
        }
        await tx.auditLog.create({
          data: {
            organizationId: null,
            actorUserId: challenge.userId,
            action:
              challenge.purpose === 'email_change'
                ? 'account.email_changed'
                : 'account.email_verified',
            targetType: 'User',
            targetId: challenge.userId,
            correlationId: 'account-verification',
          },
        });
      })
      .catch((error: unknown) => {
        if (isUniqueConstraintError(error)) throw accountUnavailable();
        throw error;
      });
    return { purpose: challenge.purpose, verified: true };
  }

  async requestEmailChange(
    auth: AuthContext,
    input: ChangeEmailInput,
  ): Promise<{ cooldownSeconds: number }> {
    await this.requirePassword(auth.userId, input.currentPassword);
    if (input.email === auth.email) throw accountUnavailable();
    if (
      await this.database.client.user.findUnique({
        where: { email: input.email },
        select: { id: true },
      })
    )
      throw accountUnavailable();
    await this.enforceCooldown(auth.userId, 'email_change');
    const issued = await this.issueChallenge(
      auth.userId,
      'email_change',
      input.email,
      1,
      this.env.EMAIL_VERIFICATION_TTL_MINUTES,
    );
    try {
      const url = new URL('/app', this.env.WEB_ORIGIN);
      url.searchParams.set('action', 'verify-email');
      url.searchParams.set('challenge', issued.id);
      url.searchParams.set('token', issued.secret);
      await this.emailSender.send({
        to: input.email,
        subject: 'Confirm your new email for AccessPulse',
        text: accountEmailText({
          heading: 'Confirm your new email address',
          introduction: 'Your current email remains active until this new address is verified.',
          action: 'Confirm new email',
          url: url.href,
          expiresInMinutes: this.env.EMAIL_VERIFICATION_TTL_MINUTES,
          unsolicitedRequestGuidance:
            'If you did not request this change, keep your current email and review your active sessions in AccessPulse Security.',
        }),
      });
      await this.audit(auth.userId, 'account.email_change_requested', 'User', auth.userId);
    } catch (error) {
      await this.invalidate(issued.id);
      throw error;
    }
    return { cooldownSeconds: this.env.AUTH_RESEND_COOLDOWN_SECONDS };
  }

  async requestPhone(
    auth: AuthContext,
    input: RequestPhoneVerificationInput,
  ): Promise<{ challengeId: string; expiresInSeconds: number }> {
    await this.requirePassword(auth.userId, input.currentPassword);
    const existing = await this.database.client.user.findUnique({
      where: { phoneNumber: input.phoneNumber },
      select: { id: true },
    });
    if (existing && existing.id !== auth.userId) throw accountUnavailable();
    await this.enforceCooldown(auth.userId, 'phone_change');
    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const issued = await this.issueChallenge(
      auth.userId,
      'phone_change',
      input.phoneNumber,
      5,
      this.env.PHONE_OTP_TTL_MINUTES,
      code,
    );
    try {
      await this.smsSender.send({
        to: input.phoneNumber,
        text: `AccessPulse code: ${code}. Expires in ${this.env.PHONE_OTP_TTL_MINUTES} minutes. Do not share this code.`,
      });
      await this.audit(auth.userId, 'account.phone_otp_requested', 'User', auth.userId);
    } catch (error) {
      await this.invalidate(issued.id);
      throw error;
    }
    return { challengeId: issued.id, expiresInSeconds: this.env.PHONE_OTP_TTL_MINUTES * 60 };
  }

  async verifyPhone(auth: AuthContext, input: VerifyPhoneInput): Promise<{ verified: true }> {
    const challenge = await this.readChallenge(
      input.challengeId,
      ['phone_verify', 'phone_change'],
      auth.userId,
    );
    if (!this.secretMatches(challenge.secretDigest, challenge.id, challenge.purpose, input.code)) {
      const updated = await this.database.client.authChallenge.update({
        where: { id: challenge.id },
        data: { attemptCount: { increment: 1 } },
        select: { attemptCount: true, maxAttempts: true },
      });
      if (updated.attemptCount >= updated.maxAttempts) await this.invalidate(challenge.id);
      throw invalidChallenge();
    }
    if (!challenge.targetValue) throw invalidChallenge();
    const now = new Date();
    await this.database.client
      .$transaction(async (tx) => {
        const claimed = await tx.authChallenge.updateMany({
          where: {
            id: challenge.id,
            userId: auth.userId,
            consumedAt: null,
            invalidatedAt: null,
            expiresAt: { gt: now },
            attemptCount: { lt: challenge.maxAttempts },
          },
          data: { consumedAt: now },
        });
        if (claimed.count !== 1) throw invalidChallenge();
        await tx.user.update({
          where: { id: auth.userId },
          data: { phoneNumber: challenge.targetValue, phoneVerifiedAt: now },
        });
        await tx.auditLog.create({
          data: {
            organizationId: null,
            actorUserId: auth.userId,
            action: 'account.phone_verified',
            targetType: 'User',
            targetId: auth.userId,
            correlationId: 'account-verification',
          },
        });
      })
      .catch((error: unknown) => {
        if (isUniqueConstraintError(error)) throw accountUnavailable();
        throw error;
      });
    return { verified: true };
  }

  async forgotPassword(email: string): Promise<void> {
    const user = await this.database.client.user.findUnique({
      where: { email },
      select: { id: true, email: true },
    });
    if (!user) return;
    try {
      await this.enforceCooldown(user.id, 'password_reset');
    } catch {
      return;
    }
    const issued = await this.issueChallenge(
      user.id,
      'password_reset',
      email,
      1,
      this.env.PASSWORD_RESET_TTL_MINUTES,
    );
    try {
      const url = new URL('/signin', this.env.WEB_ORIGIN);
      url.searchParams.set('action', 'reset-password');
      url.searchParams.set('challenge', issued.id);
      url.searchParams.set('token', issued.secret);
      await this.emailSender.send({
        to: email,
        subject: 'Reset your AccessPulse password',
        text: accountEmailText({
          heading: 'Reset your password',
          introduction:
            'Use the secure link below to choose a new password for your AccessPulse account.',
          action: 'Reset password',
          url: url.href,
          expiresInMinutes: this.env.PASSWORD_RESET_TTL_MINUTES,
          unsolicitedRequestGuidance:
            'If you did not request a password reset, you can safely ignore this email. Your password will not change.',
        }),
      });
      await this.audit(user.id, 'account.password_reset_requested', 'User', user.id);
    } catch {
      await this.invalidate(issued.id);
    }
  }

  async resetPassword(input: ResetPasswordInput): Promise<void> {
    const challenge = await this.readChallenge(input.challengeId, ['password_reset']);
    this.assertSecret(challenge.secretDigest, challenge.id, challenge.purpose, input.token);
    const hash = await this.passwords.hash(input.password);
    const now = new Date();
    await this.database.client.$transaction(async (tx) => {
      const claimed = await tx.authChallenge.updateMany({
        where: { id: challenge.id, consumedAt: null, invalidatedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now },
      });
      if (claimed.count !== 1) throw invalidChallenge();
      await tx.user.update({
        where: { id: challenge.userId },
        data: { passwordHash: hash, passwordChangedAt: now },
      });
      await tx.session.updateMany({
        where: { userId: challenge.userId, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.auditLog.create({
        data: {
          organizationId: null,
          actorUserId: challenge.userId,
          action: 'account.password_reset_completed',
          targetType: 'User',
          targetId: challenge.userId,
          correlationId: 'password-reset',
        },
      });
    });
  }

  async changePassword(auth: AuthContext, input: ChangePasswordInput): Promise<void> {
    await this.requirePassword(auth.userId, input.currentPassword);
    const hash = await this.passwords.hash(input.password);
    const now = new Date();
    await this.database.client.$transaction([
      this.database.client.user.update({
        where: { id: auth.userId },
        data: { passwordHash: hash, passwordChangedAt: now },
      }),
      this.database.client.session.updateMany({
        where: { userId: auth.userId, id: { not: auth.sessionId }, revokedAt: null },
        data: { revokedAt: now },
      }),
      this.database.client.authChallenge.updateMany({
        where: {
          userId: auth.userId,
          purpose: 'password_reset',
          consumedAt: null,
          invalidatedAt: null,
        },
        data: { invalidatedAt: now },
      }),
      this.database.client.auditLog.create({
        data: {
          organizationId: null,
          actorUserId: auth.userId,
          action: 'account.password_changed',
          targetType: 'User',
          targetId: auth.userId,
          correlationId: 'password-change',
        },
      }),
    ]);
  }

  async profile(auth: AuthContext) {
    return this.database.client.user.findUniqueOrThrow({
      where: { id: auth.userId },
      select: {
        id: true,
        displayName: true,
        email: true,
        emailVerifiedAt: true,
        phoneNumber: true,
        phoneVerifiedAt: true,
        passwordChangedAt: true,
        createdAt: true,
      },
    });
  }
  async updateProfile(auth: AuthContext, input: UpdateProfileInput) {
    return this.database.client.user.update({
      where: { id: auth.userId },
      data: { displayName: input.displayName },
      select: {
        id: true,
        displayName: true,
        email: true,
        emailVerifiedAt: true,
        phoneNumber: true,
        phoneVerifiedAt: true,
        passwordChangedAt: true,
        createdAt: true,
      },
    });
  }
  async sessions(auth: AuthContext) {
    const rows = await this.database.client.session.findMany({
      where: { userId: auth.userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, createdAt: true, lastUsedAt: true, expiresAt: true },
    });
    return rows.map((row) => ({ ...row, current: row.id === auth.sessionId }));
  }
  async revokeOtherSessions(auth: AuthContext): Promise<void> {
    await this.database.client.$transaction([
      this.database.client.session.updateMany({
        where: { userId: auth.userId, id: { not: auth.sessionId }, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      this.database.client.auditLog.create({
        data: {
          organizationId: null,
          actorUserId: auth.userId,
          action: 'account.other_sessions_revoked',
          targetType: 'User',
          targetId: auth.userId,
          correlationId: 'session-security',
        },
      }),
    ]);
  }

  private async issueChallenge(
    userId: string,
    purpose: Purpose,
    targetValue: string | null,
    maxAttempts: number,
    ttlMinutes: number,
    suppliedSecret?: string,
  ) {
    const secret = suppliedSecret ?? randomBytes(32).toString('base64url');
    return this.database.client.$transaction(async (tx) => {
      await tx.authChallenge.updateMany({
        where: { userId, purpose, consumedAt: null, invalidatedAt: null },
        data: { invalidatedAt: new Date() },
      });
      const id = randomUUID();
      await tx.authChallenge.create({
        data: {
          id,
          userId,
          purpose,
          targetValue,
          secretDigest: this.digest(id, purpose, secret),
          maxAttempts,
          expiresAt: new Date(Date.now() + ttlMinutes * 60_000),
        },
      });
      return { id, secret };
    });
  }
  private async readChallenge(id: string, purposes: Purpose[], userId?: string) {
    const challenge = await this.database.client.authChallenge.findFirst({
      where: {
        id,
        purpose: { in: purposes },
        ...(userId ? { userId } : {}),
        consumedAt: null,
        invalidatedAt: null,
        expiresAt: { gt: new Date() },
      },
    });
    if (!challenge || challenge.attemptCount >= challenge.maxAttempts) throw invalidChallenge();
    return challenge;
  }
  private async enforceCooldown(userId: string, purpose: Purpose): Promise<void> {
    const latest = await this.database.client.authChallenge.findFirst({
      where: { userId, purpose },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    if (
      latest &&
      Date.now() - latest.createdAt.getTime() < this.env.AUTH_RESEND_COOLDOWN_SECONDS * 1000
    ) {
      throw new AppException(429, {
        code: 'RESEND_COOLDOWN',
        title: 'Please wait before resending',
        detail: 'A message was sent recently. Wait before requesting another.',
      });
    }
  }
  private async requirePassword(userId: string, password: string): Promise<void> {
    const user = await this.database.client.user.findUniqueOrThrow({
      where: { id: userId },
      select: { passwordHash: true },
    });
    if (!(await this.passwords.verify(password, user.passwordHash)))
      throw new AppException(401, {
        code: 'CURRENT_PASSWORD_INVALID',
        title: 'Current password is incorrect',
        detail: 'The current password could not be verified.',
      });
  }
  private digest(id: string, purpose: string, secret: string): string {
    return createHmac('sha256', this.env.AUTH_CHALLENGE_SECRET)
      .update(`${id}:${purpose}:${secret}`)
      .digest('hex');
  }
  private secretMatches(expected: string, id: string, purpose: string, secret: string): boolean {
    const actual = this.digest(id, purpose, secret);
    return (
      expected.length === actual.length &&
      timingSafeEqual(Buffer.from(expected), Buffer.from(actual))
    );
  }
  private assertSecret(expected: string, id: string, purpose: string, secret: string): void {
    if (!this.secretMatches(expected, id, purpose, secret)) throw invalidChallenge();
  }
  private async invalidate(id: string): Promise<void> {
    await this.database.client.authChallenge.updateMany({
      where: { id, consumedAt: null },
      data: { invalidatedAt: new Date() },
    });
  }
  private async audit(
    userId: string,
    action: string,
    targetType: string,
    targetId: string,
  ): Promise<void> {
    await this.database.client.auditLog.create({
      data: {
        organizationId: null,
        actorUserId: userId,
        action,
        targetType,
        targetId,
        correlationId: 'account-security',
      },
    });
  }
}

function invalidChallenge(): AppException {
  return new AppException(400, {
    code: 'CHALLENGE_INVALID',
    title: 'Verification could not be completed',
    detail: 'The verification challenge is invalid, expired, or already used.',
  });
}
function accountUnavailable(): AppException {
  return new AppException(409, {
    code: 'ACCOUNT_DETAILS_UNAVAILABLE',
    title: 'Account details unavailable',
    detail: 'Those account details cannot be used.',
  });
}
function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}
