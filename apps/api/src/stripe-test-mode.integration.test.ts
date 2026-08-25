import Stripe from 'stripe';
import { describe, expect, it } from 'vitest';

const enabled =
  process.env.RUN_STRIPE_TEST_MODE === 'true' &&
  process.env.STRIPE_SECRET_KEY?.startsWith('sk_test_') === true;

describe.skipIf(!enabled)('Stripe test-mode gated integration', () => {
  it('authenticates to a Stripe test-mode account without creating a charge', async () => {
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
    const balance = await stripe.balance.retrieve();
    expect(balance.object).toBe('balance');
    expect(balance.livemode).toBe(false);
  });
});
