ALTER TABLE "Scan"
ADD COLUMN "newIssues" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "fixedIssues" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "regressedIssues" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "ManualCheck"
ADD COLUMN "checklistVersion" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "category" TEXT NOT NULL DEFAULT 'general';

CREATE INDEX "ManualCheck_organizationId_siteId_checklistVersion_category_idx"
ON "ManualCheck"("organizationId", "siteId", "checklistVersion", "category");
