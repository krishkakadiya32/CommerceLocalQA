import { siteIdParamsSchema } from '@accesspulse/shared';
import { Controller, Get, Param, Post, Req } from '@nestjs/common';

import {
  requireAuthContext,
  requireTenantContext,
  type AccessPulseRequest,
} from '../common/request-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { RequireOrganizationRoles } from '../organizations/organization-roles.decorator.js';
import { VerificationService } from './verification.service.js';

@Controller('v1/sites/:siteId/verification')
export class VerificationController {
  constructor(private readonly verification: VerificationService) {}

  @Get()
  @RequireOrganizationRoles('owner', 'admin', 'member')
  current(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(siteIdParamsSchema)) params: { siteId: string },
  ) {
    return this.verification.current(requireTenantContext(request), params.siteId);
  }

  @Post()
  @RequireOrganizationRoles('owner', 'admin')
  requestChallenge(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(siteIdParamsSchema)) params: { siteId: string },
  ) {
    return this.verification.request(
      requireTenantContext(request),
      requireAuthContext(request),
      params.siteId,
      request.correlationId ?? 'unavailable',
    );
  }

  @Post('check')
  @RequireOrganizationRoles('owner', 'admin')
  check(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(siteIdParamsSchema)) params: { siteId: string },
  ) {
    return this.verification.check(
      requireTenantContext(request),
      requireAuthContext(request),
      params.siteId,
      request.correlationId ?? 'unavailable',
    );
  }
}
