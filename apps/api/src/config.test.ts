import { describe, expect, it } from 'vitest';

import { appEnvironmentSchema } from './config.js';

describe('production staging configuration', () => {
  it('allows free-only billing and unavailable SMS while requiring secure email delivery', () => {
    const result = appEnvironmentSchema.safeParse({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://accesspulse:secret@postgres.example.test/accesspulse',
      REDIS_URL: 'redis://:secret@redis.example.test:6379',
      SESSION_SECRET: 'session-secret-at-least-thirty-two-characters',
      AUTH_CHALLENGE_SECRET: 'challenge-secret-at-least-thirty-two-characters',
      RATE_LIMIT_ENABLED: 'true',
      WEB_ORIGIN: 'https://accesspulse.online',
      API_PUBLIC_ORIGIN: 'https://api.accesspulse.online',
      MESSAGE_DELIVERY_MODE: 'http',
      EMAIL_DELIVERY_URL: 'https://api.resend.com/emails',
      EMAIL_DELIVERY_TOKEN: 'email-provider-token',
      EMAIL_FROM: 'AccessPulse <security@accesspulse.online>',
      S3_ENDPOINT: 'https://objects.example.test',
      S3_REGION: 'us-east-1',
      S3_BUCKET: 'accesspulse-staging',
      S3_ACCESS_KEY_ID: 'staging-access-key',
      S3_SECRET_ACCESS_KEY: 'staging-secret-key',
      STRIPE_CHECKOUT_SUCCESS_URL: 'https://accesspulse.online/?checkout=success',
      STRIPE_CHECKOUT_CANCEL_URL: 'https://accesspulse.online/?checkout=cancelled',
      STRIPE_CUSTOMER_PORTAL_RETURN_URL: 'https://accesspulse.online/',
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.STRIPE_SECRET_KEY).toBe('');
      expect(result.data.SMS_DELIVERY_URL).toBe('');
      expect(result.data.AUTH_REQUIRE_EMAIL_VERIFICATION).toBe(true);
    }
  });
});
