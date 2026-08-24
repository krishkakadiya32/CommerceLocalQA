import {
  manualCheckIdParamsSchema,
  siteIdParamsSchema,
  updateManualCheckSchema,
  type UpdateManualCheckInput,
} from '@accesspulse/shared';
import { Body, Controller, Get, Param, Patch, Req } from '@nestjs/common';

import {
  requireAuthContext,
  requireTenantContext,
  type AccessPulseRequest,
} from '../common/request-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { RequireOrganizationRoles } from '../organizations/organization-roles.decorator.js';
import { ManualChecksService } from './manual-checks.service.js';

@Controller('v1')
export class ManualChecksController {
  constructor(private readonly manualChecks: ManualChecksService) {}

  @Get('sites/:siteId/manual-checks')
  @RequireOrganizationRoles('owner', 'admin', 'member')
  list(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(siteIdParamsSchema)) params: { siteId: string },
  ) {
    return this.manualChecks.list(requireTenantContext(request), params.siteId);
  }

  @Patch('manual-checks/:manualCheckId')
  @RequireOrganizationRoles('owner', 'admin', 'member')
  update(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(manualCheckIdParamsSchema)) params: { manualCheckId: string },
    @Body(new ZodValidationPipe(updateManualCheckSchema)) input: UpdateManualCheckInput,
  ) {
    return this.manualChecks.update(
      requireTenantContext(request),
      requireAuthContext(request),
      params.manualCheckId,
      input,
      request.correlationId ?? 'unavailable',
    );
  }
}
