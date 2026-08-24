import {
  createSiteSchema,
  siteIdParamsSchema,
  updateSiteSchema,
  type CreateSiteInput,
  type UpdateSiteInput,
} from '@accesspulse/shared';
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';

import {
  requireAuthContext,
  requireTenantContext,
  type AccessPulseRequest,
} from '../common/request-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { RequireOrganizationRoles } from '../organizations/organization-roles.decorator.js';
import { SitesService } from './sites.service.js';

@Controller('v1/sites')
export class SitesController {
  constructor(private readonly sites: SitesService) {}

  @Post()
  @RequireOrganizationRoles('owner', 'admin')
  create(
    @Req() request: AccessPulseRequest,
    @Body(new ZodValidationPipe(createSiteSchema)) input: CreateSiteInput,
  ) {
    return this.sites.create(
      requireTenantContext(request),
      requireAuthContext(request),
      input,
      request.correlationId ?? 'unavailable',
    );
  }

  @Get()
  @RequireOrganizationRoles('owner', 'admin', 'member')
  list(@Req() request: AccessPulseRequest) {
    return this.sites.list(requireTenantContext(request));
  }

  @Get(':siteId')
  @RequireOrganizationRoles('owner', 'admin', 'member')
  get(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(siteIdParamsSchema)) params: { siteId: string },
  ) {
    return this.sites.get(requireTenantContext(request), params.siteId);
  }

  @Patch(':siteId')
  @RequireOrganizationRoles('owner', 'admin')
  update(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(siteIdParamsSchema)) params: { siteId: string },
    @Body(new ZodValidationPipe(updateSiteSchema)) input: UpdateSiteInput,
  ) {
    return this.sites.update(
      requireTenantContext(request),
      requireAuthContext(request),
      params.siteId,
      input,
      request.correlationId ?? 'unavailable',
    );
  }

  @Delete(':siteId')
  @RequireOrganizationRoles('owner', 'admin')
  @HttpCode(204)
  async archive(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(siteIdParamsSchema)) params: { siteId: string },
  ): Promise<void> {
    await this.sites.archive(
      requireTenantContext(request),
      requireAuthContext(request),
      params.siteId,
      request.correlationId ?? 'unavailable',
    );
  }
}
