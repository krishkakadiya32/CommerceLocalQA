import { supportRequestSchema, type SupportRequestInput } from '@accesspulse/shared';
import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';

import { DistributedRateLimit } from '../common/distributed-rate-limit.decorator.js';
import { Public } from '../common/public.decorator.js';
import type { AccessPulseRequest } from '../common/request-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { SupportService } from './support.service.js';

@Controller('v1/support')
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Public()
  @DistributedRateLimit({ limit: 5, windowMs: 15 * 60_000, scope: 'ip' })
  @Post()
  @HttpCode(202)
  async submit(
    @Req() request: AccessPulseRequest,
    @Body(new ZodValidationPipe(supportRequestSchema)) input: SupportRequestInput,
  ): Promise<{ accepted: true }> {
    await this.support.submit(input, request.correlationId ?? 'unavailable');
    return { accepted: true };
  }
}
