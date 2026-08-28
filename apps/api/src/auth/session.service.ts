import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { CookieOptions, Response } from 'express';

import { AppException } from '../common/app.exception.js';
import type { AuthContext } from '../common/request-context.js';
import { APP_ENVIRONMENT, type AppEnvironment } from '../config.js';
import { DatabaseService } from '../database/database.service.js';

const DEVELOPMENT_COOKIE_NAME = 'accesspulse_session';
const PRODUCTION_COOKIE_NAME = '__Host-accesspulse_session';

function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

@Injectable()
export class SessionService {
  readonly cookieName: string;
  private readonly cookieOptions: CookieOptions;
  private readonly ttlMilliseconds: number;

  constructor(
    private readonly database: DatabaseService,
    @Inject(APP_ENVIRONMENT) private readonly environment: AppEnvironment,
  ) {
    const production = environment.NODE_ENV === 'production';
    this.cookieName = production ? PRODUCTION_COOKIE_NAME : DEVELOPMENT_COOKIE_NAME;
    this.ttlMilliseconds = environment.SESSION_TTL_HOURS * 60 * 60 * 1000;
    this.cookieOptions = {
      httpOnly: true,
      secure: production,
      sameSite: 'lax',
      path: '/',
      maxAge: this.ttlMilliseconds,
    };
  }

  async create(userId: string): Promise<{ id: string; token: string }> {
    const token = randomBytes(32).toString('base64url');
    const session = await this.database.client.session.create({
      data: {
        userId,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + this.ttlMilliseconds),
      },
      select: { id: true },
    });
    return { id: session.id, token };
  }

  setCookie(response: Response, token: string): void {
    response.cookie(this.cookieName, token, this.cookieOptions);
  }

  clearCookie(response: Response): void {
    response.clearCookie(this.cookieName, {
      httpOnly: true,
      secure: this.environment.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
    });
  }

  readToken(cookieHeader: string | undefined): string | undefined {
    if (!cookieHeader) return undefined;
    for (const part of cookieHeader.split(';')) {
      const separator = part.indexOf('=');
      if (separator < 0) continue;
      const name = part.slice(0, separator).trim();
      if (name !== this.cookieName) continue;
      const value = part.slice(separator + 1).trim();
      try {
        return decodeURIComponent(value);
      } catch {
        return undefined;
      }
    }
    return undefined;
  }

  async authenticate(token: string | undefined): Promise<AuthContext> {
    if (!token || token.length > 128) throw this.unauthorized();
    const now = new Date();
    const session = await this.database.client.session.findFirst({
      where: {
        tokenHash: hashToken(token),
        revokedAt: null,
        expiresAt: { gt: now },
      },
      select: {
        id: true,
        activeOrganizationId: true,
        lastUsedAt: true,
        user: {
          select: {
            id: true,
            email: true,
            displayName: true,
            emailVerifiedAt: true,
            emailVerificationRequired: true,
          },
        },
      },
    });
    if (!session) throw this.unauthorized();

    if (now.getTime() - session.lastUsedAt.getTime() > 5 * 60 * 1000) {
      await this.database.client.session.updateMany({
        where: { id: session.id, revokedAt: null },
        data: { lastUsedAt: now },
      });
    }

    return {
      sessionId: session.id,
      userId: session.user.id,
      email: session.user.email,
      displayName: session.user.displayName,
      emailVerifiedAt: session.user.emailVerifiedAt,
      emailVerificationRequired: session.user.emailVerificationRequired,
      activeOrganizationId: session.activeOrganizationId,
    };
  }

  private unauthorized(): AppException {
    return new AppException(401, {
      code: 'UNAUTHORIZED',
      title: 'Authentication required',
      detail: 'A valid session is required.',
    });
  }
}
