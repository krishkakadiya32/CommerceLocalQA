# Service incident runbook

## Database outage or migration failure

- Mark API readiness unavailable and stop migrations; do not retry destructive DDL blindly.
- Confirm provider status, connection ceilings, storage, and the last successful migration.
- Keep workers from claiming new jobs if durable writes are unavailable. Restore only to an isolated target first.
- For migration failure, retain logs without secrets, assess forward-fix versus application rollback, and verify `prisma migrate status` before resuming.

## Redis, queue, or worker outage

- API readiness and abuse-sensitive routes fail closed when Redis is unavailable.
- Restore Redis, confirm BullMQ connectivity, then run/observe queued-scan reconciliation. Deterministic job IDs make replay safe.
- For stuck scans, inspect queue age and lease expiry. Restart workers gracefully; never mutate terminal Scan status manually. Escalate repeated browser/lease failures.

## S3/MinIO outage

- Accessibility findings remain valid when optional screenshots fail. Signed access/readiness reports dependency failure.
- Restore provider access, verify bucket privacy/IAM, then retry retention/delete failures. Never delete by a client-provided key or broad bucket prefix.

## Stripe webhook failure

- Preserve event receipts and inspect safe event IDs/types only. Confirm endpoint TLS, signing secret version, and Stripe delivery status.
- Replay verified events from Stripe after fixing the cause. Durable event IDs prevent duplicate effects. Never grant a plan from a success redirect.

## Stuck organization erasure

- Block tenant mutation, identify the exact erasure Organization ID, and compare database-owned artifact rows with provider deletes.
- Retry the idempotent service for that Organization only. Do not enumerate/delete arbitrary prefixes. Escalate partial storage/database state.

## Incident basics

Assign incident commander, severity, timeline, customer-impact statement, and communications owner. Preserve sanitized evidence, rotate exposed credentials, document containment/recovery, and schedule a blameless corrective review.
