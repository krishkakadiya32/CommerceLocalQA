# Security operations runbook

## Worker isolation and egress

- Run the worker as its non-root `node` user, never privileged, with all capabilities dropped, `no-new-privileges`, read-only root, bounded tmpfs/shm, CPU/memory/PID ceilings, and a Chromium-compatible seccomp policy permitting only required user-namespace syscalls. The image installs only Playwright Chromium and its runtime dependencies.
- Deny unspecified, loopback, RFC1918, CGNAT, link-local, multicast, reserved/documentation, IPv6 local/private, metadata, and control-plane destinations at the firewall. Permit public TCP 80/443 only after DNS policy; separately allow application DB/Redis/S3 control traffic.
- Because browser and application code currently share a worker network namespace, application interception remains important. A dedicated filtered browser-egress proxy or separate network namespace is recommended before high-risk scale.

## Secret rotation

Create a new secret version, deploy dual-compatible credentials where supported, roll applications, verify readiness, revoke the old version, and audit access. Session-secret rotation changes rate-limit identity only; opaque sessions remain database-revocable. Stripe webhook rotation must cover both endpoint secrets during the provider transition. Never print old/new values.

## Alerts

Alert on sustained 5xx/readiness failure, rate-limit spikes, queue age, expired worker readiness, scan/browser failure ratio, lease recovery, storage upload/delete failure, Stripe webhook verification/processing failure, database/Redis errors, and unusual artifact growth. Labels must not contain raw URLs, queries, emails, evidence, or tokens.
