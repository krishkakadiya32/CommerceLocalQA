import 'reflect-metadata';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppModule } from './app.module.js';
import { configureApplication } from './application.js';
import { BILLING_PROVIDER, type BillingProvider } from './billing/billing-provider.js';
import { appEnvironmentSchema } from './config.js';
import { DatabaseService } from './database/database.service.js';
import { ScanDestinationService } from './scans/scan-destination.service.js';
import { ScanQueueService } from './scans/scan-queue.service.js';

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'A secure M8 password!';
const runId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const emails = [
  `m8-owner-a-${runId}@example.test`,
  `m8-owner-b-${runId}@example.test`,
  `m8-member-${runId}@example.test`,
];

class FakeBillingProvider implements BillingProvider {
  readonly customerCalls: string[] = [];
  readonly checkoutCalls: Array<{ organizationId: string; planKey: string; priceId: string }> = [];
  readonly portalCalls: string[] = [];

  createCustomer(input: { organizationId: string }): Promise<{ id: string }> {
    this.customerCalls.push(input.organizationId);
    return Promise.resolve({ id: `cus_${input.organizationId}` });
  }

  createCheckoutSession(input: {
    customerId: string;
    organizationId: string;
    planKey: string;
    priceId: string;
  }): Promise<{ id: string; url: string }> {
    this.checkoutCalls.push({
      organizationId: input.organizationId,
      planKey: input.planKey,
      priceId: input.priceId,
    });
    return Promise.resolve({
      id: `cs_${this.checkoutCalls.length}`,
      url: `https://checkout.stripe.test/session-${this.checkoutCalls.length}`,
    });
  }

  createPortalSession(input: { customerId: string }): Promise<{ url: string }> {
    this.portalCalls.push(input.customerId);
    return Promise.resolve({ url: 'https://billing.stripe.test/session' });
  }

  constructWebhookEvent(rawBody: Buffer, signature: string): Stripe.Event {
    if (signature !== 'fixture-valid-signature') throw new Error('invalid signature');
    return JSON.parse(rawBody.toString('utf8')) as Stripe.Event;
  }
}

function stripeEvent(
  id: string,
  type: string,
  created: number,
  object: Record<string, unknown>,
): Stripe.Event {
  return {
    id,
    object: 'event',
    api_version: '2026-06-30.basil',
    created,
    data: { object },
    livemode: false,
    pending_webhooks: 1,
    request: null,
    type,
  } as unknown as Stripe.Event;
}

describe('M8 Stripe billing and trusted entitlements', () => {
  let app: INestApplication;
  let database: DatabaseService;
  let ownerA: ReturnType<typeof request.agent>;
  let ownerB: ReturnType<typeof request.agent>;
  let memberA: ReturnType<typeof request.agent>;
  let organizationAId: string;
  let organizationBId: string;
  let verifiedSiteBId: string;
  const eventIds: string[] = [];
  const provider = new FakeBillingProvider();
  const queue = { enqueue: vi.fn(() => Promise.resolve()) };
  const destination = { validate: vi.fn(() => Promise.resolve()) };

  beforeAll(async () => {
    process.env.DATABASE_URL ??=
      'postgresql://accesspulse:accesspulse_local_only@localhost:5432/accesspulse?schema=public';
    process.env.REDIS_URL = 'redis://localhost:6379';
    process.env.NODE_ENV = 'test';
    process.env.AUTH_REQUIRE_EMAIL_VERIFICATION = 'false';
    process.env.WEB_ORIGIN = ORIGIN;
    process.env.STRIPE_SECRET_KEY = 'sk_test_fixture_only';
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_fixture_only';
    process.env.STRIPE_PRICE_STARTER = 'price_starter_fixture';
    process.env.STRIPE_PRICE_GROWTH = 'price_growth_fixture';
    process.env.STRIPE_PRICE_AGENCY = 'price_agency_fixture';
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(BILLING_PROVIDER)
      .useValue(provider)
      .overrideProvider(ScanQueueService)
      .useValue(queue)
      .overrideProvider(ScanDestinationService)
      .useValue(destination)
      .compile();
    app = module.createNestApplication({ rawBody: true });
    configureApplication(app, appEnvironmentSchema.parse(process.env));
    await app.init();
    database = app.get(DatabaseService);
    ownerA = request.agent(app.getHttpServer());
    ownerB = request.agent(app.getHttpServer());
    memberA = request.agent(app.getHttpServer());
    await Promise.all(
      [ownerA, ownerB, memberA].map((agent, index) =>
        agent
          .post('/v1/auth/signup')
          .set('Origin', ORIGIN)
          .send({ email: emails[index], password: PASSWORD }),
      ),
    );
    organizationAId = (
      await ownerA.post('/v1/organizations').set('Origin', ORIGIN).send({ name: 'M8 Tenant A' })
    ).body.id as string;
    organizationBId = (
      await ownerB.post('/v1/organizations').set('Origin', ORIGIN).send({ name: 'M8 Tenant B' })
    ).body.id as string;
    await ownerA
      .post(`/v1/organizations/${organizationAId}/memberships`)
      .set('Origin', ORIGIN)
      .send({ email: emails[2], role: 'member' })
      .expect(201);
    await memberA
      .post('/v1/auth/active-organization')
      .set('Origin', ORIGIN)
      .send({ organizationId: organizationAId })
      .expect(204);

    const future = new Date(Date.now() + 86_400_000);
    verifiedSiteBId = (
      await database.client.site.create({
        data: {
          organizationId: organizationBId,
          name: 'M8 verified Site B',
          origin: 'https://m8-verified-b.test',
          normalizedOrigin: 'https://m8-verified-b.test',
          status: 'active',
          verifiedAt: new Date(),
          verificationExpiresAt: future,
        },
      })
    ).id;
  });

  afterAll(async () => {
    await database.client.stripeEvent.deleteMany({ where: { stripeEventId: { in: eventIds } } });
    await database.client.organization.deleteMany({
      where: { id: { in: [organizationAId, organizationBId] } },
    });
    await database.client.user.deleteMany({ where: { email: { in: emails } } });
    await app.close();
  });

  const sendWebhook = async (event: Stripe.Event, signature = 'fixture-valid-signature') => {
    eventIds.push(event.id);
    return request(app.getHttpServer())
      .post('/v1/billing/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', signature)
      .send(JSON.stringify(event));
  };

  it('provides a useful free plan and protects billing routes by session and role', async () => {
    const [free, unauthenticated, memberCheckout, memberPortal] = await Promise.all([
      ownerA.get('/v1/billing'),
      request(app.getHttpServer()).get('/v1/billing'),
      memberA.post('/v1/billing/checkout').set('Origin', ORIGIN).send({ plan: 'starter' }),
      memberA.post('/v1/billing/portal').set('Origin', ORIGIN).send({}),
    ]);
    expect(free.status).toBe(200);
    expect(free.body).toMatchObject({ plan: 'free', status: 'free' });
    expect(free.body.entitlements.maximumSites).toBeGreaterThan(0);
    const availablePlans = (free.body as unknown as { availablePlans: Array<{ key: string }> })
      .availablePlans;
    expect(availablePlans.map(({ key }) => key)).toEqual(['starter', 'growth', 'agency']);
    expect(JSON.stringify(availablePlans)).not.toContain('price_');
    expect(unauthenticated.status).toBe(401);
    expect(memberCheckout.status).toBe(403);
    expect(memberPortal.status).toBe(403);
  });

  it('maps a validated plan to a server-owned Price and prevents duplicate customers', async () => {
    const injected = await ownerA
      .post('/v1/billing/checkout')
      .set('Origin', ORIGIN)
      .send({ plan: 'starter', priceId: 'price_attacker' });
    expect(injected.status).toBe(400);
    const first = await ownerA
      .post('/v1/billing/checkout')
      .set('Origin', ORIGIN)
      .send({ plan: 'growth' });
    const second = await ownerA
      .post('/v1/billing/checkout')
      .set('Origin', ORIGIN)
      .send({ plan: 'growth' });
    expect(first.status).toBe(201);
    expect(first.body.checkoutUrl).toMatch(/^https:\/\/checkout\.stripe\.test\//);
    expect(second.status).toBe(201);
    expect(provider.customerCalls.filter((id) => id === organizationAId)).toHaveLength(1);
    expect(provider.checkoutCalls.at(-1)).toEqual({
      organizationId: organizationAId,
      planKey: 'growth',
      priceId: 'price_growth_fixture',
    });
    const subscription = await database.client.subscription.findUnique({
      where: { organizationId: organizationAId },
    });
    expect(subscription?.status).toBe('incomplete');
    expect((await ownerA.get('/v1/billing')).body.plan).toBe('free');
  });

  it('opens only the configured Customer Portal for an authorized tenant', async () => {
    const portal = await ownerA.post('/v1/billing/portal').set('Origin', ORIGIN).send({});
    expect(portal.status).toBe(201);
    expect(portal.body).toEqual({ portalUrl: 'https://billing.stripe.test/session' });
    expect(provider.portalCalls).toContain(`cus_${organizationAId}`);
  });

  it('rejects unsigned webhooks and accepts a signed subscription activation', async () => {
    const invalid = await sendWebhook(
      stripeEvent(`evt_invalid_${runId}`, 'customer.subscription.created', 100, {}),
      'invalid',
    );
    expect(invalid.status).toBe(400);
    expect(invalid.body.code).toBe('INVALID_STRIPE_SIGNATURE');

    const activated = stripeEvent(
      `evt_active_${runId}`,
      'customer.subscription.created',
      2_000_000_000,
      {
        id: `sub_${organizationAId}`,
        customer: `cus_${organizationAId}`,
        status: 'active',
        metadata: { organizationId: organizationAId },
        items: {
          data: [
            {
              price: { id: 'price_growth_fixture' },
              current_period_start: 1_999_000_000,
              current_period_end: 2_001_000_000,
            },
          ],
        },
        cancel_at_period_end: false,
      },
    );
    const response = await sendWebhook(activated);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ received: true, duplicate: false });
    const billing = await ownerA.get('/v1/billing');
    expect(billing.body).toMatchObject({ plan: 'growth', status: 'active' });
    expect(billing.body.entitlements.maximumSites).toBeGreaterThan(3);
  });

  it('deduplicates durable event receipts and ignores stale subscription state', async () => {
    const duplicate = stripeEvent(
      `evt_active_${runId}`,
      'customer.subscription.created',
      2_000_000_000,
      {},
    );
    const replay = await sendWebhook(duplicate);
    expect(replay.body).toEqual({ received: true, duplicate: true });
    expect(
      await database.client.stripeEvent.count({
        where: { stripeEventId: `evt_active_${runId}` },
      }),
    ).toBe(1);
    expect(
      await database.client.auditLog.count({
        where: {
          organizationId: organizationAId,
          correlationId: `stripe:evt_active_${runId}`,
        },
      }),
    ).toBe(1);

    await sendWebhook(
      stripeEvent(`evt_stale_${runId}`, 'customer.subscription.updated', 1_999_999_999, {
        id: `sub_${organizationAId}`,
        customer: `cus_${organizationAId}`,
        status: 'active',
        metadata: { organizationId: organizationAId },
        items: { data: [{ price: { id: 'price_starter_fixture' } }] },
      }),
    );
    expect((await ownerA.get('/v1/billing')).body.plan).toBe('growth');
  });

  it('restricts new paid usage on verified payment failure without deleting data', async () => {
    await sendWebhook(
      stripeEvent(`evt_payment_failed_${runId}`, 'invoice.payment_failed', 2_000_000_001, {
        id: `in_${runId}`,
        customer: `cus_${organizationAId}`,
        subscription: `sub_${organizationAId}`,
      }),
    );
    expect((await ownerA.get('/v1/billing')).body).toMatchObject({
      plan: 'free',
      status: 'past_due',
    });
    expect(
      await database.client.organization.findUnique({ where: { id: organizationAId } }),
    ).not.toBeNull();
  });

  it('applies newer downgrade/cancellation state without deleting tenant data', async () => {
    const retainedSite = await database.client.site.create({
      data: {
        organizationId: organizationAId,
        name: 'Retained through downgrade',
        origin: `https://retained-${runId}.test`,
        normalizedOrigin: `https://retained-${runId}.test`,
      },
    });
    await sendWebhook(
      stripeEvent(`evt_downgrade_${runId}`, 'customer.subscription.updated', 2_000_000_002, {
        id: `sub_${organizationAId}`,
        customer: `cus_${organizationAId}`,
        status: 'active',
        metadata: { organizationId: organizationAId },
        items: { data: [{ price: { id: 'price_starter_fixture' } }] },
        cancel_at_period_end: true,
      }),
    );
    expect((await ownerA.get('/v1/billing')).body).toMatchObject({
      plan: 'starter',
      cancelAtPeriodEnd: true,
    });
    await sendWebhook(
      stripeEvent(`evt_cancel_${runId}`, 'customer.subscription.deleted', 2_000_000_003, {
        id: `sub_${organizationAId}`,
        customer: `cus_${organizationAId}`,
        status: 'canceled',
        metadata: { organizationId: organizationAId },
        items: { data: [{ price: { id: 'price_starter_fixture' } }] },
      }),
    );
    expect((await ownerA.get('/v1/billing')).body).toMatchObject({
      plan: 'free',
      status: 'cancelled',
    });
    expect(
      await database.client.site.findUnique({ where: { id: retainedSite.id } }),
    ).not.toBeNull();
  });

  it('does not grant entitlements from a forged Checkout success/completion', async () => {
    await sendWebhook(
      stripeEvent(`evt_checkout_${runId}`, 'checkout.session.completed', 2_000_000_004, {
        id: `cs_forged_${runId}`,
        customer: `cus_${organizationAId}`,
        subscription: `sub_${organizationAId}`,
        metadata: { organizationId: organizationAId, planKey: 'agency' },
      }),
    );
    expect((await ownerA.get('/v1/billing')).body.plan).toBe('free');
  });

  it('atomically enforces free Site limits without touching existing data', async () => {
    await database.client.site.createMany({
      data: Array.from({ length: 7 }, (_, index) => ({
        organizationId: organizationAId,
        name: `M8 seeded Site ${index}`,
        origin: `https://m8-seeded-site-${index}-${runId}.test`,
        normalizedOrigin: `https://m8-seeded-site-${index}-${runId}.test`,
      })),
    });
    const results = [];
    for (let index = 0; index < 3; index += 1) {
      results.push(
        await ownerA
          .post('/v1/sites')
          .set('Origin', ORIGIN)
          .send({ name: `M8 Site ${index}`, url: `https://m8-site-${index}-${runId}.test` }),
      );
    }
    // Eight Sites already exist, so concurrent-safe creation stops at the Free limit of ten.
    expect(results.map((result) => result.status)).toEqual([201, 201, 409]);
    expect(results[2]?.body.code).toBe('SITE_LIMIT_EXCEEDED');
  });

  it('counts accepted scans once and never double-counts an idempotent retry', async () => {
    const periodStart = new Date();
    periodStart.setUTCDate(1);
    periodStart.setUTCHours(0, 0, 0, 0);
    await database.client.scan.createMany({
      data: Array.from({ length: 24 }, (_, index) => ({
        organizationId: organizationBId,
        siteId: verifiedSiteBId,
        idempotencyKey: `m8-seeded-${runId}-${index}`,
        trigger: 'manual' as const,
        status: 'completed' as const,
        configSnapshot: {},
        createdAt: new Date(periodStart.getTime() + index * 1_000),
      })),
    });
    const first = await ownerB
      .post(`/v1/sites/${verifiedSiteBId}/scans`)
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', `m8-idempotent-${runId}`)
      .send({});
    const retry = await ownerB
      .post(`/v1/sites/${verifiedSiteBId}/scans`)
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', `m8-idempotent-${runId}`)
      .send({});
    expect(first.status).toBe(202);
    expect(retry.status).toBe(202);
    expect(retry.body.id).toBe(first.body.id);
    expect(
      await database.client.scan.count({
        where: {
          organizationId: organizationBId,
          createdAt: { gte: periodStart },
        },
      }),
    ).toBe(25);
    await database.client.scan.update({
      where: { id: first.body.id },
      data: { status: 'completed' },
    });
    const over = await ownerB
      .post(`/v1/sites/${verifiedSiteBId}/scans`)
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', `m8-over-${runId}`)
      .send({});
    expect(over.status).toBe(429);
    expect(over.body.code).toBe('SCAN_ALLOWANCE_EXCEEDED');
  });

  it('keeps each active Organization billing view isolated', async () => {
    const foreignSwitch = await ownerB
      .post('/v1/auth/active-organization')
      .set('Origin', ORIGIN)
      .send({ organizationId: organizationAId });
    expect(foreignSwitch.status).toBe(404);
    const checkoutB = await ownerB
      .post('/v1/billing/checkout')
      .set('Origin', ORIGIN)
      .send({ plan: 'starter' });
    expect(checkoutB.status).toBe(201);
    expect(provider.checkoutCalls.at(-1)?.organizationId).toBe(organizationBId);
    expect((await ownerB.get('/v1/billing')).body.plan).toBe('free');
    await sendWebhook(
      stripeEvent(`evt_checkout_b_${runId}`, 'checkout.session.completed', 2_100_000_000, {
        id: `cs_${organizationBId}`,
        customer: `cus_${organizationBId}`,
        subscription: `sub_${organizationBId}`,
        metadata: { organizationId: organizationBId, planKey: 'starter' },
      }),
    );
    await sendWebhook(
      stripeEvent(`evt_subscription_b_${runId}`, 'customer.subscription.created', 2_100_000_000, {
        id: `sub_${organizationBId}`,
        customer: `cus_${organizationBId}`,
        status: 'active',
        metadata: { organizationId: organizationBId },
        items: { data: [{ price: { id: 'price_starter_fixture' } }] },
      }),
    );
    expect((await ownerB.get('/v1/billing')).body.plan).toBe('starter');
    expect((await ownerA.get('/v1/billing')).body.status).toBe('cancelled');
  });

  it('does not emit Stripe secrets, signatures, or Checkout URLs to logs/audit metadata', async () => {
    const logs = JSON.stringify(
      await database.client.auditLog.findMany({
        where: {
          organizationId: { in: [organizationAId, organizationBId] },
          action: { startsWith: 'billing.' },
        },
        select: { action: true, metadata: true },
      }),
    );
    expect(logs).not.toContain('sk_test_fixture_only');
    expect(logs).not.toContain('whsec_fixture_only');
    expect(logs).not.toContain('fixture-valid-signature');
    expect(logs).not.toContain('checkout.stripe.test');
  });
});
