import { organizationParamsSchema, siteParamsSchema } from '@accesspulse/shared';
import { Controller, Get, Param, Req } from '@nestjs/common';

import { requireAuthContext, type AccessPulseRequest } from '../common/request-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { RequireOrganizationRoles } from './organization-roles.decorator.js';
import { SitesReadService, type SiteSummary } from './sites-read.service.js';

@Controller('v1/organizations/:organizationId/sites')
@RequireOrganizationRoles('owner', 'admin', 'member')
export class SitesReadController {
  constructor(private readonly sites: SitesReadService) {}

  @Get()
  list(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(organizationParamsSchema)) params: { organizationId: string },
  ): Promise<SiteSummary[]> {
    return this.sites.list(params.organizationId, requireAuthContext(request).userId);
  }

  @Get(':siteId')
  get(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(siteParamsSchema))
    params: {
      organizationId: string;
      siteId: string;
    },
  ): Promise<SiteSummary> {
    return this.sites.get(params.organizationId, params.siteId, requireAuthContext(request).userId);
  }
}
