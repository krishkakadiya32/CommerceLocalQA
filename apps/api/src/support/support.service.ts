import type { SupportRequestInput } from '@accesspulse/shared';
import { Inject, Injectable, Logger } from '@nestjs/common';

import { EMAIL_SENDER, type EmailSender } from '../auth/delivery.provider.js';
import { AppException } from '../common/app.exception.js';
import { APP_ENVIRONMENT, type AppEnvironment } from '../config.js';

@Injectable()
export class SupportService {
  private readonly logger = new Logger(SupportService.name);

  constructor(
    @Inject(EMAIL_SENDER) private readonly emailSender: EmailSender,
    @Inject(APP_ENVIRONMENT) private readonly environment: AppEnvironment,
  ) {}

  async submit(input: SupportRequestInput, correlationId: string): Promise<void> {
    if (!this.environment.SUPPORT_EMAIL) throw this.unavailable();

    try {
      await this.emailSender.send({
        to: this.environment.SUPPORT_EMAIL,
        subject: `[AccessPulse support] ${input.subject}`,
        text: [
          'A customer submitted an AccessPulse support request.',
          '',
          `Name: ${input.name}`,
          `Reply email: ${input.email}`,
          `Correlation ID: ${correlationId}`,
          '',
          'Message:',
          input.message,
        ].join('\n'),
      });
    } catch {
      this.logger.error({ event: 'support_delivery_failed', correlationId });
      throw this.unavailable();
    }
  }

  private unavailable(): AppException {
    return new AppException(503, {
      code: 'SUPPORT_DELIVERY_UNAVAILABLE',
      title: 'Support message could not be delivered',
      detail:
        'Support messaging is temporarily unavailable. Your message was not sent. Please try again later.',
    });
  }
}
