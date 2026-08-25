import { applyDecorators, SetMetadata } from '@nestjs/common';

import { Public } from './public.decorator.js';

export const IS_EXTERNAL_WEBHOOK = 'accesspulse:isExternalWebhook';

export const ExternalWebhook = () =>
  applyDecorators(Public(), SetMetadata(IS_EXTERNAL_WEBHOOK, true));
