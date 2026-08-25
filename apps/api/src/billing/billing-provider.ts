import type Stripe from 'stripe';

export const BILLING_PROVIDER = Symbol('BILLING_PROVIDER');

export interface BillingProvider {
  createCustomer(input: {
    organizationId: string;
    idempotencyKey: string;
  }): Promise<{ id: string }>;
  createCheckoutSession(input: {
    customerId: string;
    organizationId: string;
    planKey: string;
    priceId: string;
    successUrl: string;
    cancelUrl: string;
    idempotencyKey: string;
  }): Promise<{ id: string; url: string }>;
  createPortalSession(input: { customerId: string; returnUrl: string }): Promise<{ url: string }>;
  constructWebhookEvent(rawBody: Buffer, signature: string, secret: string): Stripe.Event;
}
