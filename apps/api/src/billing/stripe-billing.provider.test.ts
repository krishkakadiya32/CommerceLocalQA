import Stripe from 'stripe';
import { describe, expect, it } from 'vitest';

import { appEnvironmentSchema } from '../config.js';
import { StripeBillingProvider } from './stripe-billing.provider.js';

describe('Stripe webhook signature adapter', () => {
  it('verifies the exact raw body and rejects body/signature tampering', () => {
    const secret = 'whsec_fixture_signature_secret';
    const payload = JSON.stringify({
      id: 'evt_signature_fixture',
      object: 'event',
      type: 'customer.subscription.updated',
      data: { object: { id: 'sub_fixture' } },
    });
    const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret });
    const provider = new StripeBillingProvider(
      appEnvironmentSchema.parse({
        DATABASE_URL: 'postgresql://local.test/accesspulse',
        STRIPE_SECRET_KEY: 'sk_test_fixture_only',
        STRIPE_WEBHOOK_SECRET: secret,
      }),
    );
    expect(provider.constructWebhookEvent(Buffer.from(payload), signature, secret).id).toBe(
      'evt_signature_fixture',
    );
    expect(() =>
      provider.constructWebhookEvent(Buffer.from(`${payload} `), signature, secret),
    ).toThrow();
  });
});
