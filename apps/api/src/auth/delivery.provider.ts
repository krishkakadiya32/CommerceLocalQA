import { Inject, Injectable } from '@nestjs/common';

import { AppException } from '../common/app.exception.js';
import { APP_ENVIRONMENT, type AppEnvironment } from '../config.js';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}
export interface SmsMessage {
  to: string;
  text: string;
}
export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}
export interface SmsSender {
  send(message: SmsMessage): Promise<void>;
}
export const EMAIL_SENDER = Symbol('EMAIL_SENDER');
export const SMS_SENDER = Symbol('SMS_SENDER');

export class MemoryDeliverySender implements EmailSender, SmsSender {
  readonly emails: EmailMessage[] = [];
  readonly sms: SmsMessage[] = [];
  send(message: EmailMessage | SmsMessage): Promise<void> {
    if ('subject' in message) this.emails.push(message);
    else this.sms.push(message);
    return Promise.resolve();
  }
  clear(): void {
    this.emails.length = 0;
    this.sms.length = 0;
  }
}

@Injectable()
export class HttpEmailSender implements EmailSender {
  constructor(@Inject(APP_ENVIRONMENT) private readonly env: AppEnvironment) {}
  async send(message: EmailMessage): Promise<void> {
    await sendJson(this.env.EMAIL_DELIVERY_URL, this.env.EMAIL_DELIVERY_TOKEN, {
      from: this.env.EMAIL_FROM,
      ...message,
    });
  }
}

@Injectable()
export class HttpSmsSender implements SmsSender {
  constructor(@Inject(APP_ENVIRONMENT) private readonly env: AppEnvironment) {}
  async send(message: SmsMessage): Promise<void> {
    await sendJson(this.env.SMS_DELIVERY_URL, this.env.SMS_DELIVERY_TOKEN, {
      from: this.env.SMS_FROM,
      ...message,
    });
  }
}

async function sendJson(url: string, token: string, body: object): Promise<void> {
  if (!url || !token) throw unavailable();
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'user-agent': 'AccessPulse/1.0',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw unavailable();
  } catch {
    throw unavailable();
  }
}

function unavailable(): AppException {
  return new AppException(503, {
    code: 'MESSAGE_DELIVERY_UNAVAILABLE',
    title: 'Message delivery unavailable',
    detail: 'The verification message could not be delivered. Try again later.',
  });
}

export const memoryDeliverySender = new MemoryDeliverySender();
export function createEmailSender(environment: AppEnvironment): EmailSender {
  return environment.MESSAGE_DELIVERY_MODE === 'http'
    ? new HttpEmailSender(environment)
    : memoryDeliverySender;
}
export function createSmsSender(environment: AppEnvironment): SmsSender {
  return environment.MESSAGE_DELIVERY_MODE === 'http'
    ? new HttpSmsSender(environment)
    : memoryDeliverySender;
}
