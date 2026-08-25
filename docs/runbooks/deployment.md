# Deployment and rollback runbook

## Release

1. Tag releases as `vMAJOR.MINOR.PATCH`; build once and record immutable image digests.
2. Confirm the production checklist and take/verify a database backup.
3. Run `pnpm install --frozen-lockfile`, the full validation suite, image scans, and the controlled smoke suite in CI.
4. Test `prisma migrate deploy` against a restored staging backup, then run the checked-in `migrate` image once in production.
5. Roll out API, then worker, then web while old/new versions are schema-compatible.
6. Require API readiness, worker readiness, queue-age stability, and a controlled tenant smoke test.
7. Watch error rate, latency, queue age, scan failures, browser crashes, webhook failures, and storage errors.

Future schema changes use expand/migrate/contract across separate releases. Never run `prisma migrate dev`, reset, or destructive schema commands in production.

## Rollback

Stop rollout and return applications to the previous image digests. Do not automatically reverse a database migration. If the previous binary is incompatible with the expanded schema, keep the compatible release serving, disable affected writes, and follow the migration-failure runbook. The incident commander owns rollback and customer communication.
