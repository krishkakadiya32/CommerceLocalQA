import Stripe from 'stripe';

import type { AppEnvironment } from '../config.js';
import type { BillingProvider } from './billing-provider.js';

export class StripeBillingProvider implements BillingProvider {
  private readonly stripe: Stripe | null;

  constructor(private readonly environment: AppEnvironment) {
    this.stripe = environment.STRIPE_SECRET_KEY
      ? new Stripe(environment.STRIPE_SECRET_KEY, { maxNetworkRetries: 2 })
      : null;
  }

  async createCustomer(input: { organizationId: string; idempotencyKey: string }) {
    const stripe = this.requireClient();
    const customer = await stripe.customers.create(
      { metadata: { organizationId: input.organizationId } },
      { idempotencyKey: input.idempotencyKey },
    );
    return { id: customer.id };
  }

  async createCheckoutSession(input: {
    customerId: string;
    organizationId: string;
    planKey: string;
    priceId: string;
    successUrl: string;
    cancelUrl: string;
    idempotencyKey: string;
  }) {
    const stripe = this.requireClient();
    const session = await stripe.checkout.sessions.create(
      {
        mode: 'subscription',
        customer: input.customerId,
        client_reference_id: input.organizationId,
        line_items: [{ price: input.priceId, quantity: 1 }],
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
        metadata: { organizationId: input.organizationId, planKey: input.planKey },
        subscription_data: {
          metadata: { organizationId: input.organizationId, planKey: input.planKey },
        },
      },
      { idempotencyKey: input.idempotencyKey },
    );
    if (!session.url) throw new Error('Stripe Checkout did not return a URL.');
    return { id: session.id, url: session.url };
  }

  async createPortalSession(input: { customerId: string; returnUrl: string }) {
    const stripe = this.requireClient();
    const session = await stripe.billingPortal.sessions.create({
      customer: input.customerId,
      return_url: input.returnUrl,
    });
    return { url: session.url };
  }

  constructWebhookEvent(rawBody: Buffer, signature: string, secret: string): Stripe.Event {
    return Stripe.webhooks.constructEvent(rawBody, signature, secret);
  }

  private requireClient(): Stripe {
    if (!this.stripe) throw new Error('BILLING_NOT_CONFIGURED');
    return this.stripe;
  }
}

export function createStripeBillingProvider(environment: AppEnvironment): BillingProvider {
  return new StripeBillingProvider(environment);
}
