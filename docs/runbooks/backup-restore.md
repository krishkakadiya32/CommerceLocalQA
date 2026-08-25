# Backup and restore runbook

## Production policy

- PostgreSQL: encrypted automated backups plus point-in-time recovery, cross-account/region copy according to RPO/RTO, and quarterly isolated restore drills.
- Object storage: private encrypted bucket, versioning decision, lifecycle/retention parity with the database, inventory, and recovery testing for retained artifacts.
- Configuration: back up references/versions in the secret manager and infrastructure code, never plaintext secrets in repository backups.

## Controlled local drill

With local Compose healthy, run `pnpm backup:restore-drill`. It inserts one uniquely named fixture in the development database, creates a custom-format dump inside the PostgreSQL container, restores into a uniquely named isolated database, verifies the fixture, removes only that exact source fixture, and drops only the validated isolated target. It never restores over the development database.

For a real recovery, restore PostgreSQL and objects to isolated targets, validate tenant counts and sampled `EvidenceArtifact` checksum/object relationships, rotate temporary credentials, then use an explicit cutover plan. A successful local drill does not prove a cloud backup configuration.
