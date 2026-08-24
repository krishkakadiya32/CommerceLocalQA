-- AlterTable
ALTER TABLE "Site" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "verificationExpiresAt" TIMESTAMP(3),
ADD COLUMN     "verifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "SiteVerification" ADD COLUMN     "failureCode" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE INDEX "Site_organizationId_archivedAt_createdAt_idx" ON "Site"("organizationId", "archivedAt", "createdAt");

-- CreateIndex
CREATE INDEX "SiteVerification_siteId_createdAt_idx" ON "SiteVerification"("siteId", "createdAt");

-- CreateIndex
CREATE INDEX "SiteVerification_organizationId_status_createdAt_idx" ON "SiteVerification"("organizationId", "status", "createdAt");
