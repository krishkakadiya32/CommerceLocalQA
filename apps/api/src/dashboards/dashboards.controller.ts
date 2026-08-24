import { siteIdParamsSchema } from '@accesspulse/shared';
import { Controller, Get, Param, Req } from '@nestjs/common';

import { requireTenantContext, type AccessPulseRequest } from '../common/request-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { RequireOrganizationRoles } from '../organizations/organization-roles.decorator.js';
import { DashboardsService } from './dashboards.service.js';

@Controller('v1')
export class DashboardsController {
  constructor(private readonly dashboards: DashboardsService) {}

  @Get('dashboard')
  @RequireOrganizationRoles('owner', 'admin', 'member')
  organization(@Req() request: AccessPulseRequest) {
    return this.dashboards.organization(requireTenantContext(request));
  }

  @Get('sites/:siteId/dashboard')
  @RequireOrganizationRoles('owner', 'admin', 'member')
  site(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(siteIdParamsSchema)) params: { siteId: string },
  ) {
    return this.dashboards.site(requireTenantContext(request), params.siteId);
  }
}
