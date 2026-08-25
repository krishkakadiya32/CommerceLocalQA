import { billingCheckoutSchema, type BillingCheckoutInput } from '@accesspulse/shared';
import { Body, Controller, Get, Headers, HttpCode, Post, Req } from '@nestjs/common';

import { ExternalWebhook } from '../common/external-webhook.decorator.js';
import { DistributedRateLimit } from '../common/distributed-rate-limit.decorator.js';
import {
  requireAuthContext,
  requireTenantContext,
  type AccessPulseRequest,
} from '../common/request-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { RequireOrganizationRoles } from '../organizations/organization-roles.decorator.js';
import { BillingService } from './billing.service.js';

@Controller('v1/billing')
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get()
  @RequireOrganizationRoles('owner', 'admin', 'member')
  get(@Req() request: AccessPulseRequest) {
    return this.billing.get(requireTenantContext(request));
  }

  @Post('checkout')
  @DistributedRateLimit({ limit: 10, windowMs: 60_000, scope: 'tenant' })
  @RequireOrganizationRoles('owner', 'admin')
  checkout(
    @Req() request: AccessPulseRequest,
    @Body(new ZodValidationPipe(billingCheckoutSchema)) input: BillingCheckoutInput,
  ) {
    return this.billing.checkout(
      requireTenantContext(request),
      requireAuthContext(request),
      input,
      request.correlationId ?? 'unavailable',
    );
  }

  @Post('portal')
  @DistributedRateLimit({ limit: 10, windowMs: 60_000, scope: 'tenant' })
  @RequireOrganizationRoles('owner', 'admin')
  portal(@Req() request: AccessPulseRequest) {
    return this.billing.portal(
      requireTenantContext(request),
      requireAuthContext(request),
      request.correlationId ?? 'unavailable',
    );
  }

  @Post('webhooks/stripe')
  @ExternalWebhook()
  @DistributedRateLimit({ limit: 120, windowMs: 60_000, scope: 'ip' })
  @HttpCode(200)
  webhook(@Req() request: AccessPulseRequest, @Headers('stripe-signature') signature?: string) {
    return this.billing.webhook(request.rawBody, signature);
  }
}
