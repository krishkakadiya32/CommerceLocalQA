param(
  [Parameter(Mandatory = $true)][string]$Email,
  [Parameter(Mandatory = $true)][string]$Confirmation
)

$ErrorActionPreference = 'Stop'
if ($Email -notmatch '^m8-live-[0-9]+@example\.test$' -or $Confirmation -ne $Email) {
  throw 'Cleanup requires an exact m8-live numeric fixture email and matching confirmation.'
}
$runId = [regex]::Match($Email, '^m8-live-([0-9]+)@example\.test$').Groups[1].Value
$primaryName = "M8 Live $runId"
$secondaryName = "M8 Live Second $runId"

$sql = @"
DO `$cleanup`$
DECLARE
  fixture_user_id text;
  membership_count integer;
  safe_membership_count integer;
  artifact_count integer;
  active_scan_count integer;
BEGIN
  SELECT id INTO fixture_user_id FROM "User" WHERE email = '$Email';
  IF fixture_user_id IS NULL THEN RAISE EXCEPTION 'Fixture not found'; END IF;
  SELECT count(*) INTO membership_count FROM "Membership" WHERE "userId" = fixture_user_id;
  SELECT count(*) INTO safe_membership_count
    FROM "Membership" m JOIN "Organization" o ON o.id = m."organizationId"
    WHERE m."userId" = fixture_user_id AND o.name IN ('$primaryName', '$secondaryName');
  IF membership_count <> safe_membership_count THEN RAISE EXCEPTION 'User owns non-fixture memberships'; END IF;
  SELECT count(*) INTO artifact_count FROM "EvidenceArtifact" a
    WHERE a."organizationId" IN (SELECT "organizationId" FROM "Membership" WHERE "userId" = fixture_user_id)
      AND a."deletedAt" IS NULL;
  IF artifact_count <> 0 THEN RAISE EXCEPTION 'Fixture has retained objects; use organization erasure'; END IF;
  SELECT count(*) INTO active_scan_count FROM "Scan" s
    WHERE s."organizationId" IN (SELECT "organizationId" FROM "Membership" WHERE "userId" = fixture_user_id)
      AND s.status::text IN ('queued','running');
  IF active_scan_count <> 0 THEN RAISE EXCEPTION 'Fixture has active scans'; END IF;
  DELETE FROM "Organization" WHERE id IN (
    SELECT "organizationId" FROM "Membership" WHERE "userId" = fixture_user_id
  ) AND name IN ('$primaryName', '$secondaryName');
  DELETE FROM "User" WHERE id = fixture_user_id AND NOT EXISTS (
    SELECT 1 FROM "Membership" WHERE "userId" = fixture_user_id
  );
END
`$cleanup`$;
"@

$sql | & docker compose exec -T postgres psql -U accesspulse -d accesspulse -v ON_ERROR_STOP=1
if ($LASTEXITCODE -ne 0) { throw "Smoke fixture cleanup failed with exit code $LASTEXITCODE." }
Write-Output "Removed exact smoke fixture $Email after ownership, artifact, and active-scan checks."
