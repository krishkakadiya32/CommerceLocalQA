-- Add the M3 orchestration state without discarding pre-existing Scan rows.
ALTER TABLE "Scan"
ADD COLUMN "idempotencyKey" TEXT,
ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN "enqueuedAt" TIMESTAMP(3),
ADD COLUMN "completedAt" TIMESTAMP(3),
ADD COLUMN "failedAt" TIMESTAMP(3),
ADD COLUMN "cancelledAt" TIMESTAMP(3),
ADD COLUMN "attemptCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "leaseToken" TEXT,
ADD COLUMN "leaseExpiresAt" TIMESTAMP(3);

-- Historical records did not have client idempotency keys. Their immutable IDs
-- are safe, tenant-local backfill values and cannot collide for this constraint.
UPDATE "Scan" SET "idempotencyKey" = "id" WHERE "idempotencyKey" IS NULL;
ALTER TABLE "Scan" ALTER COLUMN "idempotencyKey" SET NOT NULL;

CREATE UNIQUE INDEX "Scan_organizationId_siteId_idempotencyKey_key"
ON "Scan"("organizationId", "siteId", "idempotencyKey");

CREATE INDEX "Scan_organizationId_createdAt_idx" ON "Scan"("organizationId", "createdAt");
CREATE INDEX "Scan_siteId_createdAt_idx" ON "Scan"("siteId", "createdAt");
CREATE INDEX "Scan_status_leaseExpiresAt_idx" ON "Scan"("status", "leaseExpiresAt");
