import { organizationErasureSchema, type OrganizationErasureInput } from '@accesspulse/shared';
import { Body, Controller, Post, Req } from '@nestjs/common';

import {
  requireAuthContext,
  requireTenantContext,
  type AccessPulseRequest,
} from '../common/request-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { DistributedRateLimit } from '../common/distributed-rate-limit.decorator.js';
import { RequireOrganizationRoles } from './organization-roles.decorator.js';
import { OrganizationErasureService } from './organization-erasure.service.js';

@Controller('v1/organization-erasure')
export class OrganizationErasureController {
  constructor(private readonly erasure: OrganizationErasureService) {}

  @Post()
  @DistributedRateLimit({ limit: 3, windowMs: 60 * 60_000, scope: 'tenant' })
  @RequireOrganizationRoles('owner')
  erase(
    @Req() request: AccessPulseRequest,
    @Body(new ZodValidationPipe(organizationErasureSchema)) _input: OrganizationErasureInput,
  ) {
    void _input;
    return this.erasure.erase(
      requireTenantContext(request),
      requireAuthContext(request),
      request.correlationId ?? 'unavailable',
    );
  }
}
