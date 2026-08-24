ALTER TABLE "Scan"
  ADD COLUMN "scannerVersion" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "fingerprintVersion" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "crawlScopeVersion" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "coverageComplete" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "pagesDiscovered" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "pagesAttempted" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "pagesCompleted" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "pagesFailed" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "budgetExhausted" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "partialReason" TEXT;

ALTER TABLE "ScannedPage"
  ADD COLUMN "depth" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "discoveryParentUrl" TEXT,
  ADD COLUMN "crawlKey" TEXT;

ALTER TABLE "AccessibilityIssue"
  ADD COLUMN "ignoredPreviousStatus" "IssueStatus",
  ADD COLUMN "firstSeenAt" TIMESTAMP(3),
  ADD COLUMN "lastSeenAt" TIMESTAMP(3),
  ADD COLUMN "fixedAt" TIMESTAMP(3),
  ADD COLUMN "regressedAt" TIMESTAMP(3),
  ADD COLUMN "ignoredAt" TIMESTAMP(3);

UPDATE "AccessibilityIssue"
SET "firstSeenAt" = "createdAt", "lastSeenAt" = "updatedAt";

ALTER TABLE "AccessibilityIssue"
  ALTER COLUMN "firstSeenAt" SET NOT NULL,
  ALTER COLUMN "firstSeenAt" SET DEFAULT CURRENT_TIMESTAMP,
  ALTER COLUMN "lastSeenAt" SET NOT NULL,
  ALTER COLUMN "lastSeenAt" SET DEFAULT CURRENT_TIMESTAMP;

CREATE UNIQUE INDEX "ScannedPage_scanId_crawlKey_key" ON "ScannedPage"("scanId", "crawlKey");
CREATE INDEX "Scan_organizationId_siteId_coverageComplete_createdAt_idx"
  ON "Scan"("organizationId", "siteId", "coverageComplete", "createdAt");
CREATE INDEX "AccessibilityIssue_organizationId_siteId_status_lastSeenAt_idx"
  ON "AccessibilityIssue"("organizationId", "siteId", "status", "lastSeenAt");
