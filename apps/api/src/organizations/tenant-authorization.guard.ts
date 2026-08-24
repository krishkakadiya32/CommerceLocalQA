import type { MembershipRole } from '@accesspulse/shared';
import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { AppException } from '../common/app.exception.js';
import { requireAuthContext, type AccessPulseRequest } from '../common/request-context.js';
import { AuthorizationService } from './authorization.service.js';
import { REQUIRED_ORGANIZATION_ROLES } from './organization-roles.decorator.js';

@Injectable()
export class TenantAuthorizationGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authorization: AuthorizationService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const roles = this.reflector.getAllAndOverride<MembershipRole[]>(REQUIRED_ORGANIZATION_ROLES, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!roles) return true;

    const request = context.switchToHttp().getRequest<AccessPulseRequest>();
    const auth = requireAuthContext(request);
    const parameter = request.params.organizationId;
    if (Array.isArray(parameter)) {
      throw new AppException(400, {
        code: 'INVALID_INPUT',
        title: 'Invalid organization identifier',
        detail: 'A valid organization identifier is required.',
      });
    }
    const organizationId = parameter || auth.activeOrganizationId;
    if (!organizationId) {
      throw new AppException(409, {
        code: 'ACTIVE_ORGANIZATION_REQUIRED',
        title: 'Select an organization',
        detail: 'Select an active organization before accessing this resource.',
      });
    }
    request.tenant = await this.authorization.resolveTenant(auth.userId, organizationId, roles);
    return true;
  }
}
