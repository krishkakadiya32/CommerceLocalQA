ALTER TYPE "SubscriptionStatus" ADD VALUE IF NOT EXISTS 'incomplete_expired';
ALTER TYPE "SubscriptionStatus" ADD VALUE IF NOT EXISTS 'paused';

ALTER TABLE "Subscription"
  ADD COLUMN "stripePriceId" TEXT,
  ADD COLUMN "currentPeriodStart" TIMESTAMP(3),
  ADD COLUMN "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "trialEnd" TIMESTAMP(3),
  ADD COLUMN "lastStripeEventAt" TIMESTAMP(3),
  ADD COLUMN "lastStripeEventId" TEXT;

CREATE UNIQUE INDEX "Subscription_organizationId_key" ON "Subscription"("organizationId");
CREATE INDEX "Subscription_status_currentPeriodEnd_idx" ON "Subscription"("status", "currentPeriodEnd");

CREATE TABLE "StripeEvent" (
  "id" TEXT NOT NULL,
  "stripeEventId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "eventCreatedAt" TIMESTAMP(3) NOT NULL,
  "payloadSha256" TEXT NOT NULL,
  "organizationId" TEXT,
  "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StripeEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StripeEvent_stripeEventId_key" ON "StripeEvent"("stripeEventId");
CREATE INDEX "StripeEvent_organizationId_processedAt_idx" ON "StripeEvent"("organizationId", "processedAt");
CREATE INDEX "StripeEvent_eventType_eventCreatedAt_idx" ON "StripeEvent"("eventType", "eventCreatedAt");
ALTER TABLE "StripeEvent" ADD CONSTRAINT "StripeEvent_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
