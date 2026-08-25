$ErrorActionPreference = 'Stop'

$suffix = [guid]::NewGuid().ToString('N')
$fixtureId = "restore-drill-$suffix"
$fixtureSlug = "restore-drill-$suffix"
$restoreDatabase = "accesspulse_restore_drill_$suffix"
$dumpPath = "/tmp/accesspulse-restore-drill-$suffix.dump"

if ($suffix -notmatch '^[a-f0-9]{32}$' -or $restoreDatabase -notmatch '^accesspulse_restore_drill_[a-f0-9]{32}$' -or $dumpPath -notmatch '^/tmp/accesspulse-restore-drill-[a-f0-9]{32}\.dump$') {
  throw 'Unsafe restore-drill identifier.'
}

function Invoke-DockerCommand([string[]]$Arguments) {
  & docker @Arguments
  if ($LASTEXITCODE -ne 0) { throw "Docker command failed with exit code $LASTEXITCODE." }
}

try {
  $insertSql = "INSERT INTO `"Organization`" (`"id`",`"name`",`"slug`",`"createdAt`",`"updatedAt`") VALUES ('$fixtureId','Restore drill fixture','$fixtureSlug',NOW(),NOW());"
  $insertSql | & docker compose exec -T postgres psql -U accesspulse -d accesspulse -v ON_ERROR_STOP=1
  if ($LASTEXITCODE -ne 0) { throw 'Restore-drill fixture creation failed.' }
  Invoke-DockerCommand @('compose', 'exec', '-T', 'postgres', 'pg_dump', '-U', 'accesspulse', '-d', 'accesspulse', '-Fc', '-f', $dumpPath)
  Invoke-DockerCommand @('compose', 'exec', '-T', 'postgres', 'createdb', '-U', 'accesspulse', $restoreDatabase)
  Invoke-DockerCommand @('compose', 'exec', '-T', 'postgres', 'pg_restore', '-U', 'accesspulse', '-d', $restoreDatabase, $dumpPath)
  $verifySql = "SELECT count(*) FROM `"Organization`" WHERE `"id`"='$fixtureId';"
  $verified = $verifySql | & docker compose exec -T postgres psql -U accesspulse -d $restoreDatabase -tA
  if ($LASTEXITCODE -ne 0 -or $verified.Trim() -ne '1') { throw 'Restored fixture verification failed.' }
  Write-Output "Backup/restore drill PASS: fixture $fixtureId restored into isolated database $restoreDatabase."
}
finally {
  $deleteSql = "DELETE FROM `"Organization`" WHERE `"id`"='$fixtureId' AND `"slug`"='$fixtureSlug';"
  $deleteSql | & docker compose exec -T postgres psql -U accesspulse -d accesspulse -v ON_ERROR_STOP=1
  if ($LASTEXITCODE -ne 0) { throw 'Restore-drill source cleanup failed.' }
  Invoke-DockerCommand @('compose', 'exec', '-T', 'postgres', 'dropdb', '-U', 'accesspulse', '--if-exists', $restoreDatabase)
  Invoke-DockerCommand @('compose', 'exec', '-T', 'postgres', 'rm', '-f', '--', $dumpPath)
}
