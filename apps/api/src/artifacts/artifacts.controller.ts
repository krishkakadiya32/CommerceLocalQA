import { artifactIdParamsSchema } from '@accesspulse/shared';
import { Controller, Delete, Get, HttpCode, Param, Req } from '@nestjs/common';

import {
  requireAuthContext,
  requireTenantContext,
  type AccessPulseRequest,
} from '../common/request-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { DistributedRateLimit } from '../common/distributed-rate-limit.decorator.js';
import { RequireOrganizationRoles } from '../organizations/organization-roles.decorator.js';
import { ArtifactsService } from './artifacts.service.js';

@Controller('v1/artifacts')
export class ArtifactsController {
  constructor(private readonly artifacts: ArtifactsService) {}

  @Get(':artifactId/export')
  @DistributedRateLimit({ limit: 12, windowMs: 60_000, scope: 'tenant' })
  @RequireOrganizationRoles('owner', 'admin', 'member')
  export(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(artifactIdParamsSchema)) params: { artifactId: string },
  ) {
    return this.artifacts.export(requireTenantContext(request), params.artifactId);
  }

  @Get(':artifactId/access')
  @DistributedRateLimit({ limit: 30, windowMs: 60_000, scope: 'tenant' })
  @RequireOrganizationRoles('owner', 'admin', 'member')
  access(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(artifactIdParamsSchema)) params: { artifactId: string },
  ) {
    return this.artifacts.access(requireTenantContext(request), params.artifactId);
  }

  @Delete(':artifactId')
  @RequireOrganizationRoles('owner', 'admin')
  @HttpCode(204)
  async delete(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(artifactIdParamsSchema)) params: { artifactId: string },
  ): Promise<void> {
    await this.artifacts.delete(
      requireTenantContext(request),
      requireAuthContext(request),
      params.artifactId,
      request.correlationId ?? 'unavailable',
    );
  }
}
