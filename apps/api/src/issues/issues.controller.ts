import {
  issueIdParamsSchema,
  issueQuerySchema,
  siteIdParamsSchema,
  updateIssueSchema,
  type IssueQueryInput,
  type UpdateIssueInput,
} from '@accesspulse/shared';
import { Body, Controller, Get, Param, Patch, Query, Req } from '@nestjs/common';

import {
  requireAuthContext,
  requireTenantContext,
  type AccessPulseRequest,
} from '../common/request-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { RequireOrganizationRoles } from '../organizations/organization-roles.decorator.js';
import { IssuesService } from './issues.service.js';

@Controller('v1')
export class IssuesController {
  constructor(private readonly issues: IssuesService) {}

  @Get('sites/:siteId/issues')
  @RequireOrganizationRoles('owner', 'admin', 'member')
  list(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(siteIdParamsSchema)) params: { siteId: string },
    @Query(new ZodValidationPipe(issueQuerySchema)) query: IssueQueryInput,
  ) {
    return this.issues.list(requireTenantContext(request), params.siteId, query);
  }

  @Get('issues/:issueId')
  @RequireOrganizationRoles('owner', 'admin', 'member')
  get(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(issueIdParamsSchema)) params: { issueId: string },
  ) {
    return this.issues.get(requireTenantContext(request), params.issueId);
  }

  @Patch('issues/:issueId')
  @RequireOrganizationRoles('owner', 'admin')
  update(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(issueIdParamsSchema)) params: { issueId: string },
    @Body(new ZodValidationPipe(updateIssueSchema)) input: UpdateIssueInput,
  ) {
    return this.issues.update(
      requireTenantContext(request),
      requireAuthContext(request),
      params.issueId,
      input,
      request.correlationId ?? 'unavailable',
    );
  }
}
