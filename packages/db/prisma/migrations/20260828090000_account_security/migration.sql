CREATE TYPE "AuthChallengePurpose" AS ENUM ('email_verify', 'email_change', 'phone_verify', 'phone_change', 'password_reset');

ALTER TABLE "User"
  ADD COLUMN "emailVerifiedAt" TIMESTAMP(3),
  ADD COLUMN "emailVerificationRequired" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "phoneNumber" TEXT,
  ADD COLUMN "phoneVerifiedAt" TIMESTAMP(3),
  ADD COLUMN "passwordChangedAt" TIMESTAMP(3);

-- Existing accounts retain access under the documented legacy policy. New rows use true.
ALTER TABLE "User" ALTER COLUMN "emailVerificationRequired" SET DEFAULT true;
CREATE UNIQUE INDEX "User_phoneNumber_key" ON "User"("phoneNumber");

CREATE TABLE "AuthChallenge" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "purpose" "AuthChallengePurpose" NOT NULL,
  "secretDigest" TEXT NOT NULL,
  "targetValue" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "invalidatedAt" TIMESTAMP(3),
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuthChallenge_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AuthChallenge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "AuthChallenge_userId_purpose_createdAt_idx" ON "AuthChallenge"("userId", "purpose", "createdAt");
CREATE INDEX "AuthChallenge_expiresAt_consumedAt_invalidatedAt_idx" ON "AuthChallenge"("expiresAt", "consumedAt", "invalidatedAt");

ALTER TABLE "AuditLog" ALTER COLUMN "organizationId" DROP NOT NULL;
