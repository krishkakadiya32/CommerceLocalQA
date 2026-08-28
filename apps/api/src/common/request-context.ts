import type { MembershipRole } from '@accesspulse/shared';
import type { Request } from 'express';

import { AppException } from './app.exception.js';

export interface AuthContext {
  sessionId: string;
  userId: string;
  email: string;
  displayName: string | null;
  emailVerifiedAt: Date | null;
  emailVerificationRequired: boolean;
  activeOrganizationId: string | null;
}

export interface TenantContext {
  organizationId: string;
  membershipId: string;
  role: MembershipRole;
}

export interface AccessPulseRequest extends Request {
  auth?: AuthContext;
  tenant?: TenantContext;
  correlationId?: string;
  rawBody?: Buffer;
}

export function requireAuthContext(request: AccessPulseRequest): AuthContext {
  if (!request.auth) {
    throw new AppException(500, {
      code: 'AUTH_CONTEXT_MISSING',
      title: 'Authentication context unavailable',
      detail: 'The request authentication context was not initialized.',
    });
  }
  return request.auth;
}

export function requireTenantContext(request: AccessPulseRequest): TenantContext {
  if (!request.tenant) {
    throw new AppException(500, {
      code: 'TENANT_CONTEXT_MISSING',
      title: 'Tenant context unavailable',
      detail: 'The request tenant context was not initialized.',
    });
  }
  return request.tenant;
}
