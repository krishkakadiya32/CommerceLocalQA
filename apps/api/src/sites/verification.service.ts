import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { SITE_AUDIT_ACTIONS, SITE_VERIFICATION_META_NAME } from '@accesspulse/shared';
import { NetworkSecurityError, SafePublicHttpClient } from '@accesspulse/shared/network-security';
import { Inject, Injectable } from '@nestjs/common';
import { parse, type DefaultTreeAdapterMap } from 'parse5';

import { AppException } from '../common/app.exception.js';
import type { AuthContext, TenantContext } from '../common/request-context.js';
import { DatabaseService } from '../database/database.service.js';
import { SitesService } from './sites.service.js';

export const SAFE_PUBLIC_HTTP_CLIENT = Symbol('SAFE_PUBLIC_HTTP_CLIENT');

const CHALLENGE_LIFETIME_MS = 24 * 60 * 60 * 1_000;
const VERIFIED_LIFETIME_MS = 180 * 24 * 60 * 60 * 1_000;

const verificationSelection = {
  id: true,
  method: true,
  status: true,
  expiresAt: true,
  verifiedAt: true,
  failureCode: true,
  createdAt: true,
  updatedAt: true,
};

function digest(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function metaValues(node: DefaultTreeAdapterMap['node'], values: string[]): void {
  if ('tagName' in node && node.tagName === 'meta') {
    const attributes = node.attrs;
    const name = attributes.find(({ name }) => name.toLowerCase() === 'name')?.value;
    const content = attributes.find(({ name }) => name.toLowerCase() === 'content')?.value;
    if (name?.toLowerCase() === SITE_VERIFICATION_META_NAME && content !== undefined) {
      values.push(content);
    }
  }
  if ('childNodes' in node) {
    for (const child of node.childNodes) metaValues(child, values);
  }
}

@Injectable()
export class VerificationService {
  constructor(
    private readonly database: DatabaseService,
    private readonly sites: SitesService,
    @Inject(SAFE_PUBLIC_HTTP_CLIENT) private readonly http: SafePublicHttpClient,
  ) {}

  async current(tenant: TenantContext, siteId: string) {
    await this.sites.get(tenant, siteId);
    return this.database.client.siteVerification.findFirst({
      where: { organizationId: tenant.organizationId, siteId },
      orderBy: { createdAt: 'desc' },
      select: verificationSelection,
    });
  }

  async request(tenant: TenantContext, auth: AuthContext, siteId: string, correlationId: string) {
    await this.sites.get(tenant, siteId);
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + CHALLENGE_LIFETIME_MS);
    const verification = await this.database.client.$transaction(async (transaction) => {
      await transaction.siteVerification.updateMany({
        where: { organizationId: tenant.organizationId, siteId, status: 'pending' },
        data: { status: 'expired', failureCode: 'CHALLENGE_ROTATED' },
      });
      const created = await transaction.siteVerification.create({
        data: {
          organizationId: tenant.organizationId,
          siteId,
          method: 'meta_tag',
          tokenHash: digest(token),
          expiresAt,
        },
        select: verificationSelection,
      });
      const updated = await transaction.site.updateMany({
        where: { id: siteId, organizationId: tenant.organizationId, archivedAt: null },
        data: {
          status: 'pending_verification',
          verifiedAt: null,
          verificationExpiresAt: expiresAt,
        },
      });
      if (updated.count !== 1) throw this.sites.notFound();
      await transaction.auditLog.create({
        data: {
          organizationId: tenant.organizationId,
          actorUserId: auth.userId,
          action: SITE_AUDIT_ACTIONS.verificationRequested,
          targetType: 'Site',
          targetId: siteId,
          metadata: { method: 'meta_tag', verificationId: created.id, expiresAt },
          correlationId,
        },
      });
      return created;
    });
    return {
      ...verification,
      token,
      metaTag: `<meta name="${SITE_VERIFICATION_META_NAME}" content="${token}">`,
      tokenDisclosure: 'The token is returned only with this challenge response.',
    };
  }

  async check(tenant: TenantContext, auth: AuthContext, siteId: string, correlationId: string) {
    await this.sites.expireStale(tenant.organizationId);
    const site = await this.database.client.site.findFirst({
      where: { id: siteId, organizationId: tenant.organizationId, archivedAt: null },
      select: { id: true, origin: true },
    });
    if (!site) throw this.sites.notFound();
    const challenge = await this.database.client.siteVerification.findFirst({
      where: { organizationId: tenant.organizationId, siteId },
      orderBy: { createdAt: 'desc' },
      select: { ...verificationSelection, tokenHash: true },
    });
    if (!challenge) {
      throw new AppException(409, {
        code: 'VERIFICATION_CHALLENGE_REQUIRED',
        title: 'Verification challenge required',
        detail: 'Request a verification challenge before checking the website.',
      });
    }
    if (challenge.status === 'expired' || challenge.expiresAt <= new Date()) {
      throw new AppException(410, {
        code: 'VERIFICATION_EXPIRED',
        title: 'Verification challenge expired',
        detail: 'Request a new verification challenge and update the website meta tag.',
      });
    }
    if (challenge.status !== 'pending') {
      throw new AppException(409, {
        code: 'VERIFICATION_CHALLENGE_REQUIRED',
        title: 'New verification challenge required',
        detail: 'Request a new verification challenge before checking the website again.',
      });
    }

    let values: string[];
    try {
      const response = await this.http.get(site.origin, {
        maximumRedirects: 3,
        timeoutMs: 8_000,
        maximumBytes: 512 * 1_024,
        allowedContentTypes: ['text/html', 'application/xhtml+xml'],
        redirectPolicy: (from, to) =>
          from.hostname.toLowerCase() === to.hostname.toLowerCase() &&
          !(from.protocol === 'https:' && to.protocol === 'http:'),
      });
      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw new NetworkSecurityError(
          'INVALID_RESPONSE',
          'The website returned an invalid status.',
        );
      }
      values = [];
      metaValues(parse(Buffer.from(response.body).toString('utf8')), values);
    } catch (error) {
      if (error instanceof NetworkSecurityError) {
        await this.recordFailure(tenant, auth, siteId, challenge.id, error.code, correlationId);
        throw this.networkProblem(error.code);
      }
      throw error;
    }

    const expected = Buffer.from(challenge.tokenHash, 'hex');
    const matched = values.some((value) => {
      const actual = Buffer.from(digest(value), 'hex');
      return actual.length === expected.length && timingSafeEqual(actual, expected);
    });
    if (!matched) {
      const code =
        values.length === 0 ? 'VERIFICATION_TOKEN_NOT_FOUND' : 'VERIFICATION_TOKEN_MISMATCH';
      await this.recordFailure(tenant, auth, siteId, challenge.id, code, correlationId);
      throw new AppException(422, {
        code,
        title:
          values.length === 0 ? 'Verification meta tag not found' : 'Verification token mismatch',
        detail:
          values.length === 0
            ? 'Add the AccessPulse verification meta tag to the public home page.'
            : 'The public home page contains a different AccessPulse verification token.',
      });
    }

    const now = new Date();
    const trustExpiresAt = new Date(now.getTime() + VERIFIED_LIFETIME_MS);
    return this.database.client.$transaction(async (transaction) => {
      const updated = await transaction.siteVerification.updateMany({
        where: {
          id: challenge.id,
          organizationId: tenant.organizationId,
          siteId,
          status: 'pending',
        },
        data: { status: 'verified', verifiedAt: now, expiresAt: trustExpiresAt, failureCode: null },
      });
      if (updated.count !== 1) {
        throw new AppException(409, {
          code: 'VERIFICATION_STATE_CHANGED',
          title: 'Verification state changed',
          detail: 'Request a new challenge and try verification again.',
        });
      }
      await transaction.site.updateMany({
        where: { id: siteId, organizationId: tenant.organizationId, archivedAt: null },
        data: { status: 'active', verifiedAt: now, verificationExpiresAt: trustExpiresAt },
      });
      await transaction.auditLog.create({
        data: {
          organizationId: tenant.organizationId,
          actorUserId: auth.userId,
          action: SITE_AUDIT_ACTIONS.verificationSucceeded,
          targetType: 'Site',
          targetId: siteId,
          metadata: { method: 'meta_tag', verificationId: challenge.id, expiresAt: trustExpiresAt },
          correlationId,
        },
      });
      return transaction.siteVerification.findFirstOrThrow({
        where: { id: challenge.id, organizationId: tenant.organizationId, siteId },
        select: verificationSelection,
      });
    });
  }

  private async recordFailure(
    tenant: TenantContext,
    auth: AuthContext,
    siteId: string,
    verificationId: string,
    failureCode: string,
    correlationId: string,
  ): Promise<void> {
    await this.database.client.$transaction(async (transaction) => {
      await transaction.siteVerification.updateMany({
        where: {
          id: verificationId,
          organizationId: tenant.organizationId,
          siteId,
          status: 'pending',
        },
        data: { status: 'failed', failureCode },
      });
      await transaction.site.updateMany({
        where: { id: siteId, organizationId: tenant.organizationId, archivedAt: null },
        data: { status: 'pending_verification', verifiedAt: null, verificationExpiresAt: null },
      });
      await transaction.auditLog.create({
        data: {
          organizationId: tenant.organizationId,
          actorUserId: auth.userId,
          action: SITE_AUDIT_ACTIONS.verificationFailed,
          targetType: 'Site',
          targetId: siteId,
          metadata: { method: 'meta_tag', verificationId, reason: failureCode },
          correlationId,
        },
      });
    });
  }

  private networkProblem(code: string): AppException {
    if (code === 'REQUEST_TIMEOUT') {
      return new AppException(504, {
        code: 'VERIFICATION_TIMEOUT',
        title: 'Website request timed out',
        detail: 'The public website did not respond before the verification timeout.',
      });
    }
    if (code === 'DNS_LOOKUP_FAILED' || code === 'SITE_UNREACHABLE') {
      return new AppException(502, {
        code: 'SITE_UNREACHABLE',
        title: 'Website unreachable',
        detail: 'AccessPulse could not reach the public website.',
      });
    }
    if (code === 'UNSAFE_DESTINATION' || code === 'UNSAFE_REDIRECT') {
      return new AppException(422, {
        code: 'UNSAFE_DESTINATION',
        title: 'Unsafe verification destination',
        detail:
          'The website or one of its redirects does not resolve to an allowed public destination.',
      });
    }
    return new AppException(422, {
      code: `VERIFICATION_${code}`,
      title: 'Website response rejected',
      detail: 'The public website response could not be used for ownership verification.',
    });
  }
}
