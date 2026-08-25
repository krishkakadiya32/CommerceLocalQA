CREATE TYPE "ArtifactType" AS ENUM ('screenshot');
CREATE TYPE "ArtifactStatus" AS ENUM ('pending', 'available', 'delete_failed', 'deleted');

ALTER TABLE "Organization"
ADD COLUMN "erasureRequestedAt" TIMESTAMP(3),
ADD COLUMN "erasedAt" TIMESTAMP(3);

CREATE TABLE "EvidenceArtifact" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "siteId" TEXT NOT NULL,
  "scanId" TEXT NOT NULL,
  "scannedPageId" TEXT NOT NULL,
  "artifactType" "ArtifactType" NOT NULL,
  "status" "ArtifactStatus" NOT NULL DEFAULT 'pending',
  "storageProvider" TEXT NOT NULL DEFAULT 's3',
  "storageAlias" TEXT NOT NULL DEFAULT 'evidence',
  "objectKey" TEXT NOT NULL,
  "contentType" TEXT NOT NULL,
  "byteSize" INTEGER NOT NULL,
  "checksumSha256" TEXT NOT NULL,
  "retentionUntil" TIMESTAMP(3) NOT NULL,
  "deletionAttemptedAt" TIMESTAMP(3),
  "deletedAt" TIMESTAMP(3),
  "failureCode" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "EvidenceArtifact_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EvidenceArtifact_objectKey_key" ON "EvidenceArtifact"("objectKey");
CREATE UNIQUE INDEX "EvidenceArtifact_scannedPageId_artifactType_key" ON "EvidenceArtifact"("scannedPageId", "artifactType");
CREATE INDEX "EvidenceArtifact_organizationId_status_createdAt_idx" ON "EvidenceArtifact"("organizationId", "status", "createdAt");
CREATE INDEX "EvidenceArtifact_organizationId_retentionUntil_status_idx" ON "EvidenceArtifact"("organizationId", "retentionUntil", "status");
CREATE INDEX "EvidenceArtifact_scanId_scannedPageId_idx" ON "EvidenceArtifact"("scanId", "scannedPageId");
CREATE INDEX "EvidenceArtifact_status_retentionUntil_idx" ON "EvidenceArtifact"("status", "retentionUntil");

ALTER TABLE "EvidenceArtifact" ADD CONSTRAINT "EvidenceArtifact_organizationId_fkey"
FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EvidenceArtifact" ADD CONSTRAINT "EvidenceArtifact_siteId_organizationId_fkey"
FOREIGN KEY ("siteId", "organizationId") REFERENCES "Site"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EvidenceArtifact" ADD CONSTRAINT "EvidenceArtifact_scanId_siteId_organizationId_fkey"
FOREIGN KEY ("scanId", "siteId", "organizationId") REFERENCES "Scan"("id", "siteId", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EvidenceArtifact" ADD CONSTRAINT "EvidenceArtifact_scannedPageId_scanId_siteId_organizationId_fkey"
FOREIGN KEY ("scannedPageId", "scanId", "siteId", "organizationId") REFERENCES "ScannedPage"("id", "scanId", "siteId", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
