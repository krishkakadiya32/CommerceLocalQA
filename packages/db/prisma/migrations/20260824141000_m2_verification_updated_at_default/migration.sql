-- Keep existing M2 databases aligned with the data-safe default now present in
-- the baseline M2 migration. This is idempotent for fresh migration histories.
ALTER TABLE "SiteVerification"
ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
