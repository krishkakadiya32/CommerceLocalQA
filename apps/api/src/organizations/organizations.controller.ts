import {
  createOrganizationSchema,
  organizationParamsSchema,
  updateOrganizationSchema,
  type CreateOrganizationInput,
  type UpdateOrganizationInput,
} from '@accesspulse/shared';
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';

import { requireAuthContext, type AccessPulseRequest } from '../common/request-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { RequireOrganizationRoles } from './organization-roles.decorator.js';
import {
  OrganizationsService,
  type OrganizationMembershipSummary,
} from './organizations.service.js';

@Controller('v1/organizations')
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  @Post()
  async create(
    @Req() request: AccessPulseRequest,
    @Body(new ZodValidationPipe(createOrganizationSchema)) input: CreateOrganizationInput,
  ) {
    return this.organizations.create(
      input,
      requireAuthContext(request),
      request.correlationId ?? 'unavailable',
    );
  }

  @Get()
  list(@Req() request: AccessPulseRequest): Promise<OrganizationMembershipSummary[]> {
    return this.organizations.list(requireAuthContext(request).userId);
  }

  @RequireOrganizationRoles('owner', 'admin', 'member')
  @Get(':organizationId')
  get(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(organizationParamsSchema)) params: { organizationId: string },
  ) {
    const auth = requireAuthContext(request);
    return this.organizations.getDashboard(params.organizationId, auth.userId);
  }

  @RequireOrganizationRoles('owner', 'admin')
  @Patch(':organizationId')
  update(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(organizationParamsSchema)) params: { organizationId: string },
    @Body(new ZodValidationPipe(updateOrganizationSchema)) input: UpdateOrganizationInput,
  ) {
    return this.organizations.update(
      params.organizationId,
      input,
      requireAuthContext(request),
      request.correlationId ?? 'unavailable',
    );
  }

  @RequireOrganizationRoles('owner')
  @Delete(':organizationId')
  @HttpCode(204)
  async archive(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(organizationParamsSchema)) params: { organizationId: string },
  ): Promise<void> {
    await this.organizations.archive(
      params.organizationId,
      requireAuthContext(request),
      request.correlationId ?? 'unavailable',
    );
  }
}
