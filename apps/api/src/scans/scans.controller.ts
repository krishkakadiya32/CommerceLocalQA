import {
  requestScanSchema,
  scanHistoryQuerySchema,
  scanIdParamsSchema,
  siteIdParamsSchema,
  type RequestScanInput,
  type ScanHistoryQueryInput,
} from '@accesspulse/shared';
import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req } from '@nestjs/common';

import {
  requireAuthContext,
  requireTenantContext,
  type AccessPulseRequest,
} from '../common/request-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { DistributedRateLimit } from '../common/distributed-rate-limit.decorator.js';
import { RequireOrganizationRoles } from '../organizations/organization-roles.decorator.js';
import { ScansService } from './scans.service.js';

@Controller('v1')
export class ScansController {
  constructor(private readonly scans: ScansService) {}

  @Post('sites/:siteId/scans')
  @DistributedRateLimit({ limit: 10, windowMs: 60_000, scope: 'tenant' })
  @HttpCode(202)
  @RequireOrganizationRoles('owner', 'admin')
  request(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(siteIdParamsSchema)) params: { siteId: string },
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body(new ZodValidationPipe(requestScanSchema)) input: RequestScanInput,
  ) {
    return this.scans.request(
      requireTenantContext(request),
      requireAuthContext(request),
      params.siteId,
      idempotencyKey,
      input,
      request.correlationId ?? 'unavailable',
    );
  }

  @Get('sites/:siteId/scans')
  @RequireOrganizationRoles('owner', 'admin', 'member')
  list(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(siteIdParamsSchema)) params: { siteId: string },
    @Query(new ZodValidationPipe(scanHistoryQuerySchema)) query: ScanHistoryQueryInput,
  ) {
    return this.scans.list(requireTenantContext(request), params.siteId, query);
  }

  @Get('scans/:scanId')
  @RequireOrganizationRoles('owner', 'admin', 'member')
  get(
    @Req() request: AccessPulseRequest,
    @Param(new ZodValidationPipe(scanIdParamsSchema)) params: { scanId: string },
  ) {
    return this.scans.get(requireTenantContext(request), params.scanId);
  }
}
