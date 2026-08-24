import { PRODUCT_DISCLAIMER, PRODUCT_NAME } from '@accesspulse/shared';
import { Controller, Get } from '@nestjs/common';

import { Public } from './common/public.decorator.js';

interface HealthResponse {
  service: string;
  status: 'ok';
  time: string;
  disclaimer: string;
}

@Controller()
export class HealthController {
  @Public()
  @Get('health/live')
  getLiveness(): HealthResponse {
    return {
      service: `${PRODUCT_NAME} API`,
      status: 'ok',
      time: new Date().toISOString(),
      disclaimer: PRODUCT_DISCLAIMER,
    };
  }
}
