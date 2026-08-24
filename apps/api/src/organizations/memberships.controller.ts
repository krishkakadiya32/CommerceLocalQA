import {
  addMembershipSchema,
  membershipParamsSchema,
  organizationParamsSchema,
  updateMembershipSchema,
  type AddMembershipInput,
  type UpdateMembershipInput,
} from '@accesspulse/shared';
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';

import { requireAuthContext, type AccessPulseRequest } from '../common/request-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { MembershipsService, type MembershipListItem } from './memberships.service.js';
import { RequireOrganizationRoles } from './organization-roles.decorator.js';

@Controller('v1/organizations/:organizationId/memberships')
@RequireOrganizationRoles('owner', 'admin', 'member')
export class MembershipsController {
  constructor(private readonly memberships: MembershipsService) {}

  @Get()
  list(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(organizationParamsSchema)) params: { organizationId: string },
  ): Promise<MembershipListItem[]> {
    return this.memberships.list(params.organizationId, requireAuthContext(request).userId);
  }

  @RequireOrganizationRoles('owner', 'admin')
  @Post()
  add(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(organizationParamsSchema)) params: { organizationId: string },
    @Body(new ZodValidationPipe(addMembershipSchema)) input: AddMembershipInput,
  ): Promise<MembershipListItem> {
    return this.memberships.add(
      params.organizationId,
      input,
      requireAuthContext(request),
      request.correlationId ?? 'unavailable',
    );
  }

  @RequireOrganizationRoles('owner', 'admin')
  @Patch(':membershipId')
  updateRole(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(membershipParamsSchema))
    params: {
      organizationId: string;
      membershipId: string;
    },
    @Body(new ZodValidationPipe(updateMembershipSchema)) input: UpdateMembershipInput,
  ) {
    return this.memberships.updateRole(
      params.organizationId,
      params.membershipId,
      input,
      requireAuthContext(request),
      request.correlationId ?? 'unavailable',
    );
  }

  @RequireOrganizationRoles('owner', 'admin')
  @Delete(':membershipId')
  @HttpCode(204)
  async remove(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(membershipParamsSchema))
    params: {
      organizationId: string;
      membershipId: string;
    },
  ): Promise<void> {
    await this.memberships.remove(
      params.organizationId,
      params.membershipId,
      requireAuthContext(request),
      request.correlationId ?? 'unavailable',
    );
  }
}
