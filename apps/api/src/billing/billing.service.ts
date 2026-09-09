import { createHash } from 'node:crypto';

import {
  BILLING_AUDIT_ACTIONS,
  PLAN_CATALOG,
  currentUtcBillingPeriod,
  resolveEffectivePlan,
  type BillingCheckoutInput,
  type BillingPlanKey,
  type BillingStatus,
} from '@accesspulse/shared';
import { Inject, Injectable } from '@nestjs/common';
import type Stripe from 'stripe';
import type { Prisma } from '@accesspulse/db';

import { AppException } from '../common/app.exception.js';
import type { AuthContext, TenantContext } from '../common/request-context.js';
import { APP_ENVIRONMENT, type AppEnvironment } from '../config.js';
import { DatabaseService } from '../database/database.service.js';
import { BILLING_PROVIDER, type BillingProvider } from './billing-provider.js';

type StripeObject = Record<string, unknown>;

function stringId(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && 'id' in value && typeof value.id === 'string') {
    return value.id;
  }
  return null;
}

function metadata(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object') return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
}

function unixDate(value: unknown): Date | null {
  return typeof value === 'number' && Number.isFinite(value) ? new Date(value * 1_000) : null;
}

function mapStripeStatus(value: unknown): Exclude<BillingStatus, 'free'> {
  switch (value) {
    case 'active':
    case 'trialing':
    case 'past_due':
    case 'unpaid':
    case 'incomplete':
    case 'incomplete_expired':
    case 'paused':
      return value;
    case 'canceled':
    case 'cancelled':
      return 'cancelled';
    default:
      return 'incomplete';
  }
}

function entitlementSnapshot(plan: BillingPlanKey): Prisma.InputJsonValue {
  return { ...PLAN_CATALOG[plan].entitlements };
}

function isUniqueConstraintError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === 'P2002');
}

@Injectable()
export class BillingService {
  constructor(
    private readonly database: DatabaseService,
    @Inject(BILLING_PROVIDER) private readonly provider: BillingProvider,
    @Inject(APP_ENVIRONMENT) private readonly environment: AppEnvironment,
  ) {}

  async get(tenant: TenantContext) {
    const subscription = await this.database.client.subscription.findUnique({
      where: { organizationId: tenant.organizationId },
      select: {
        planKey: true,
        status: true,
        currentPeriodStart: true,
        currentPeriodEnd: true,
        cancelAtPeriodEnd: true,
        trialEnd: true,
      },
    });
    const plan = resolveEffectivePlan(subscription?.planKey, subscription?.status);
    const period = currentUtcBillingPeriod();
    const [sites, scans, artifacts] = await Promise.all([
      this.database.client.site.count({
        where: { organizationId: tenant.organizationId, archivedAt: null },
      }),
      this.database.client.scan.count({
        where: {
          organizationId: tenant.organizationId,
          createdAt: { gte: period.start, lt: period.end },
        },
      }),
      this.database.client.evidenceArtifact.aggregate({
        where: {
          organizationId: tenant.organizationId,
          status: { in: ['pending', 'available'] },
          deletedAt: null,
        },
        _sum: { byteSize: true },
        _count: { _all: true },
      }),
    ]);
    return {
      plan: plan.key,
      planName: plan.name,
      status: subscription?.status ?? 'free',
      currentPeriodStart: subscription?.currentPeriodStart ?? period.start,
      currentPeriodEnd: subscription?.currentPeriodEnd ?? period.end,
      cancelAtPeriodEnd: subscription?.cancelAtPeriodEnd ?? false,
      trialEnd: subscription?.trialEnd ?? null,
      hasBillingCustomer: Boolean(subscription),
      checkoutAvailable: Boolean(
        this.environment.STRIPE_SECRET_KEY &&
          this.environment.STRIPE_PRICE_STARTER &&
          this.environment.STRIPE_PRICE_GROWTH &&
          this.environment.STRIPE_PRICE_AGENCY,
      ),
      entitlements: plan.entitlements,
      availablePlans: Object.values(PLAN_CATALOG)
        .filter(({ key }) => key !== 'free')
        .map((available) => ({
          key: available.key,
          name: available.name,
          entitlements: available.entitlements,
        })),
      usage: {
        sites,
        scansThisPeriod: scans,
        retainedArtifactBytes: artifacts._sum.byteSize ?? 0,
        retainedArtifactCount: artifacts._count._all,
      },
    };
  }

  async checkout(
    tenant: TenantContext,
    auth: AuthContext,
    input: BillingCheckoutInput,
    correlationId: string,
  ) {
    const priceId = this.priceId(input.plan);
    if (!priceId || !this.environment.STRIPE_SECRET_KEY) throw this.notConfigured();
    const customerId = await this.ensureCustomer(tenant.organizationId);
    try {
      const tenMinuteWindow = Math.floor(Date.now() / 600_000);
      const session = await this.provider.createCheckoutSession({
        customerId,
        organizationId: tenant.organizationId,
        planKey: input.plan,
        priceId,
        successUrl: this.environment.STRIPE_CHECKOUT_SUCCESS_URL,
        cancelUrl: this.environment.STRIPE_CHECKOUT_CANCEL_URL,
        idempotencyKey: `checkout-${tenant.organizationId}-${input.plan}-${tenMinuteWindow}`,
      });
      await this.database.client.auditLog.create({
        data: {
          organizationId: tenant.organizationId,
          actorUserId: auth.userId,
          action: BILLING_AUDIT_ACTIONS.checkoutStarted,
          targetType: 'Subscription',
          metadata: { planKey: input.plan },
          correlationId,
        },
      });
      return { checkoutUrl: session.url };
    } catch (error) {
      if (error instanceof AppException) throw error;
      throw this.providerUnavailable();
    }
  }

  async portal(tenant: TenantContext, auth: AuthContext, correlationId: string) {
    const subscription = await this.database.client.subscription.findUnique({
      where: { organizationId: tenant.organizationId },
      select: { id: true, stripeCustomerId: true },
    });
    if (!subscription) {
      throw new AppException(409, {
        code: 'BILLING_CUSTOMER_REQUIRED',
        title: 'Billing account required',
        detail: 'Start Checkout before opening the billing portal.',
      });
    }
    if (!this.environment.STRIPE_SECRET_KEY) throw this.notConfigured();
    try {
      const session = await this.provider.createPortalSession({
        customerId: subscription.stripeCustomerId,
        returnUrl: this.environment.STRIPE_CUSTOMER_PORTAL_RETURN_URL,
      });
      await this.database.client.auditLog.create({
        data: {
          organizationId: tenant.organizationId,
          actorUserId: auth.userId,
          action: BILLING_AUDIT_ACTIONS.portalOpened,
          targetType: 'Subscription',
          targetId: subscription.id,
          correlationId,
        },
      });
      return { portalUrl: session.url };
    } catch {
      throw this.providerUnavailable();
    }
  }

  async webhook(rawBody: Buffer | undefined, signature: string | undefined) {
    if (!rawBody || !signature || !this.environment.STRIPE_WEBHOOK_SECRET) {
      throw this.invalidSignature();
    }
    let event: Stripe.Event;
    try {
      event = this.provider.constructWebhookEvent(
        rawBody,
        signature,
        this.environment.STRIPE_WEBHOOK_SECRET,
      );
    } catch {
      throw this.invalidSignature();
    }
    try {
      return await this.processWebhookEvent(event, rawBody);
    } catch (error) {
      if (isUniqueConstraintError(error)) return { received: true, duplicate: true };
      throw error;
    }
  }

  private async ensureCustomer(organizationId: string): Promise<string> {
    return this.database.client.$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`billing-customer:${organizationId}`}, 0))`;
      const existing = await transaction.subscription.findUnique({ where: { organizationId } });
      if (existing) return existing.stripeCustomerId;
      let customer: { id: string };
      try {
        customer = await this.provider.createCustomer({
          organizationId,
          idempotencyKey: `customer-${organizationId}`,
        });
      } catch {
        throw this.providerUnavailable();
      }
      await transaction.subscription.create({
        data: {
          organizationId,
          stripeCustomerId: customer.id,
          planKey: 'free',
          status: 'incomplete',
          entitlementSnapshot: entitlementSnapshot('free'),
        },
      });
      return customer.id;
    });
  }

  private async processWebhookEvent(event: Stripe.Event, rawBody: Buffer) {
    const eventTime = new Date(event.created * 1_000);
    const object = event.data.object as unknown as StripeObject;
    return this.database.client.$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`stripe-event:${event.id}`}, 0))`;
      const duplicate = await transaction.stripeEvent.findUnique({
        where: { stripeEventId: event.id },
        select: { id: true },
      });
      if (duplicate) return { received: true, duplicate: true };

      let organizationId = metadata(object.metadata).organizationId ?? null;
      const customerId = stringId(object.customer);
      const stripeSubscriptionId = event.type.startsWith('customer.subscription.')
        ? stringId(object.id)
        : stringId(object.subscription);
      const known =
        (stripeSubscriptionId
          ? await transaction.subscription.findUnique({
              where: { stripeSubscriptionId },
            })
          : null) ??
        (customerId
          ? await transaction.subscription.findUnique({ where: { stripeCustomerId: customerId } })
          : null);
      organizationId ??= known?.organizationId ?? null;

      const organization = organizationId
        ? await transaction.organization.findFirst({
            where: { id: organizationId, erasedAt: null },
            select: { id: true },
          })
        : null;
      const customerConflict = Boolean(
        known && organization && known.organizationId !== organization.id,
      );
      if (organization && !customerConflict) {
        if (event.type.startsWith('customer.subscription.')) {
          await this.applySubscriptionEvent(
            transaction,
            organization.id,
            object,
            event.id,
            eventTime,
            event.type === 'customer.subscription.deleted',
          );
        } else if (event.type === 'checkout.session.completed') {
          await this.applyCheckoutCompletion(transaction, organization.id, object);
        } else if (event.type === 'invoice.payment_failed' && known) {
          await this.applyPaymentFailure(transaction, known.id, event.id, eventTime);
        }
      }

      await transaction.stripeEvent.create({
        data: {
          stripeEventId: event.id,
          eventType: event.type,
          eventCreatedAt: eventTime,
          payloadSha256: createHash('sha256').update(rawBody).digest('hex'),
          organizationId: organization && !customerConflict ? organization.id : null,
        },
      });
      return { received: true, duplicate: false };
    });
  }

  private async applySubscriptionEvent(
    transaction: Parameters<Parameters<typeof this.database.client.$transaction>[0]>[0],
    organizationId: string,
    object: StripeObject,
    eventId: string,
    eventTime: Date,
    deleted: boolean,
  ): Promise<void> {
    const customerId = stringId(object.customer);
    const stripeSubscriptionId = stringId(object.id);
    if (!customerId || !stripeSubscriptionId) return;
    const existing = await transaction.subscription.findUnique({ where: { organizationId } });
    if (existing?.stripeCustomerId !== customerId) return;
    if (existing?.lastStripeEventAt && existing.lastStripeEventAt >= eventTime) return;

    const status = deleted ? 'cancelled' : mapStripeStatus(object.status);
    const priceId = this.subscriptionPriceId(object);
    const planKey = this.planForPrice(priceId);
    const effective = resolveEffectivePlan(planKey, status);
    const currentPeriodStart = this.subscriptionPeriodDate(object, 'current_period_start');
    const currentPeriodEnd = this.subscriptionPeriodDate(object, 'current_period_end');
    const action =
      status === 'cancelled'
        ? BILLING_AUDIT_ACTIONS.subscriptionCancelled
        : !existing || (existing.status !== 'active' && status === 'active')
          ? BILLING_AUDIT_ACTIONS.subscriptionActivated
          : BILLING_AUDIT_ACTIONS.subscriptionChanged;
    const changed =
      !existing ||
      existing.planKey !== planKey ||
      existing.status !== status ||
      existing.cancelAtPeriodEnd !== Boolean(object.cancel_at_period_end);

    const subscription = await transaction.subscription.upsert({
      where: { organizationId },
      create: {
        organizationId,
        stripeCustomerId: customerId,
        stripeSubscriptionId,
        stripePriceId: priceId,
        planKey,
        status,
        currentPeriodStart,
        currentPeriodEnd,
        cancelAtPeriodEnd: Boolean(object.cancel_at_period_end),
        trialEnd: unixDate(object.trial_end),
        lastStripeEventAt: eventTime,
        lastStripeEventId: eventId,
        entitlementSnapshot: entitlementSnapshot(effective.key),
      },
      update: {
        stripeSubscriptionId,
        stripePriceId: priceId,
        planKey,
        status,
        currentPeriodStart,
        currentPeriodEnd,
        cancelAtPeriodEnd: Boolean(object.cancel_at_period_end),
        trialEnd: unixDate(object.trial_end),
        lastStripeEventAt: eventTime,
        lastStripeEventId: eventId,
        entitlementSnapshot: entitlementSnapshot(effective.key),
      },
    });
    if (changed) {
      await transaction.auditLog.create({
        data: {
          organizationId,
          action,
          targetType: 'Subscription',
          targetId: subscription.id,
          metadata: { planKey: effective.key, status },
          correlationId: `stripe:${eventId}`,
        },
      });
    }
  }

  private async applyCheckoutCompletion(
    transaction: Parameters<Parameters<typeof this.database.client.$transaction>[0]>[0],
    organizationId: string,
    object: StripeObject,
  ): Promise<void> {
    const customerId = stringId(object.customer);
    if (!customerId) return;
    const existing = await transaction.subscription.findUnique({ where: { organizationId } });
    if (!existing || existing.stripeCustomerId !== customerId) return;
    await transaction.subscription.update({
      where: { organizationId },
      data: {
        stripeSubscriptionId: stringId(object.subscription) ?? existing.stripeSubscriptionId,
      },
    });
    // Checkout return/completion is intentionally not sufficient to grant a paid plan.
  }

  private async applyPaymentFailure(
    transaction: Parameters<Parameters<typeof this.database.client.$transaction>[0]>[0],
    subscriptionId: string,
    eventId: string,
    eventTime: Date,
  ): Promise<void> {
    const existing = await transaction.subscription.findUnique({ where: { id: subscriptionId } });
    if (!existing || (existing.lastStripeEventAt && existing.lastStripeEventAt >= eventTime))
      return;
    await transaction.subscription.update({
      where: { id: subscriptionId },
      data: {
        status: 'past_due',
        entitlementSnapshot: entitlementSnapshot('free'),
        lastStripeEventAt: eventTime,
        lastStripeEventId: eventId,
      },
    });
    await transaction.auditLog.create({
      data: {
        organizationId: existing.organizationId,
        action: BILLING_AUDIT_ACTIONS.subscriptionChanged,
        targetType: 'Subscription',
        targetId: existing.id,
        metadata: { planKey: 'free', status: 'past_due' },
        correlationId: `stripe:${eventId}`,
      },
    });
  }

  private subscriptionPriceId(object: StripeObject): string | null {
    const items = object.items as { data?: Array<{ price?: { id?: unknown } }> } | undefined;
    const value = items?.data?.[0]?.price?.id;
    return typeof value === 'string' ? value : null;
  }

  private subscriptionPeriodDate(
    object: StripeObject,
    field: 'current_period_start' | 'current_period_end',
  ): Date | null {
    const direct = unixDate(object[field]);
    if (direct) return direct;
    const items = object.items as { data?: StripeObject[] } | undefined;
    return unixDate(items?.data?.[0]?.[field]);
  }

  private priceId(plan: BillingPlanKey): string {
    return {
      free: '',
      starter: this.environment.STRIPE_PRICE_STARTER,
      growth: this.environment.STRIPE_PRICE_GROWTH,
      agency: this.environment.STRIPE_PRICE_AGENCY,
    }[plan];
  }

  private planForPrice(priceId: string | null): BillingPlanKey {
    if (priceId && priceId === this.environment.STRIPE_PRICE_STARTER) return 'starter';
    if (priceId && priceId === this.environment.STRIPE_PRICE_GROWTH) return 'growth';
    if (priceId && priceId === this.environment.STRIPE_PRICE_AGENCY) return 'agency';
    return 'free';
  }

  private notConfigured(): AppException {
    return new AppException(503, {
      code: 'BILLING_NOT_CONFIGURED',
      title: 'Billing is not configured',
      detail: 'Paid plan checkout is not available in this environment.',
    });
  }

  private providerUnavailable(): AppException {
    return new AppException(503, {
      code: 'BILLING_PROVIDER_UNAVAILABLE',
      title: 'Billing provider unavailable',
      detail: 'Billing is temporarily unavailable. No subscription change was made.',
    });
  }

  private invalidSignature(): AppException {
    return new AppException(400, {
      code: 'INVALID_STRIPE_SIGNATURE',
      title: 'Invalid webhook signature',
      detail: 'The webhook signature could not be verified.',
    });
  }
}
