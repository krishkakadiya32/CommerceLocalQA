CREATE TYPE "PageScanStatus" AS ENUM ('completed', 'failed');

ALTER TABLE "ScannedPage"
  ADD COLUMN "title" TEXT,
  ADD COLUMN "outcome" "PageScanStatus" NOT NULL DEFAULT 'completed',
  ADD COLUMN "issueCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "requestCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "responseBytes" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "failureCode" TEXT,
  ADD COLUMN "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "completedAt" TIMESTAMP(3);

ALTER TABLE "AccessibilityIssue"
  ADD COLUMN "impact" "IssueImpact" NOT NULL DEFAULT 'needs_review',
  ADD COLUMN "title" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "description" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "helpUrl" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "axeTags" JSONB NOT NULL DEFAULT '[]';

ALTER TABLE "IssueOccurrence"
  ADD COLUMN "htmlSnippet" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "axeTarget" JSONB NOT NULL DEFAULT '[]';

CREATE INDEX "ScannedPage_scanId_outcome_createdAt_idx"
  ON "ScannedPage"("scanId", "outcome", "createdAt");
CREATE INDEX "AccessibilityIssue_organizationId_siteId_axeRuleId_updatedAt_idx"
  ON "AccessibilityIssue"("organizationId", "siteId", "axeRuleId", "updatedAt");
CREATE INDEX "IssueOccurrence_scanId_scannedPageId_createdAt_idx"
  ON "IssueOccurrence"("scanId", "scannedPageId", "createdAt");
