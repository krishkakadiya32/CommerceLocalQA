# AccessPulse production checklist

This checklist distinguishes repository evidence from external launch work. Repository completion is not a public deployment and automated accessibility results are not a compliance certificate.

## A. Verified automatically

- Frozen pnpm install, format, lint, strict typecheck, tests, build, and Prisma validation.
- Checked-in migrations apply with `prisma migrate deploy` and report current status.
- API/web/worker production images build as non-root multi-stage images.
- Runtime images apply available Debian security updates and remove npm/corepack. On 2026-08-28, checksum-verified Trivy 0.72.0 scanned the exact immutable API, web, worker, and migration image IDs with `--severity CRITICAL,HIGH --ignore-unfixed --exit-code 1`; all four returned zero fixable Critical/High findings. CI repeats this gate for every release build.
- The separate non-blocking scan reported only vendor-unavailable Debian findings: API 4 Critical/26 High, web 4/26, worker 7/47, and migration 4/26. Their statuses are `affected`, `fix_deferred`, or `will_not_fix`; no fixed version was available. These base-image findings are accepted for the repository checkpoint because the images are patched to current Debian 12 packages, run non-root/read-only with reduced capabilities, and are rescanned on each release. Production operators must monitor vendor updates and re-evaluate reachability before deployment.
- Redis-backed abuse limits, strict CORS/CSRF, session cookie flags, security headers, liveness/readiness, graceful shutdown, and stranded-scan reconciliation tests.
- Cross-tenant, SSRF/browser, artifact, erasure, and Stripe webhook regression suites.
- Repository/current-history secret pattern scan, dependency audit, controlled restore drill, and production-like fixture flow.

## B. Requires external credential or account

- Production PostgreSQL, Redis, and private S3/R2 credentials in a secret manager.
- Stripe live-mode Products/Prices, restricted secret key, webhook endpoint/signing secret, Customer Portal, and a tax configuration decision. A free-only staging environment may omit Stripe configuration; paid checkout remains unavailable.
- Error monitoring/log/metric sink credentials and tested alert delivery.
- DNS provider and TLS certificate/proxy credentials.
- Production email gateway account, secret-managed API credentials, verified sending domain/address, and real delivery acceptance tests. SMS may remain unavailable in staging; a public production launch still requires an approved SMS sender identity and acceptance test if phone verification is offered.
- Confirm `MESSAGE_DELIVERY_MODE=http`; production configuration validation rejects memory delivery.
- Set `WEB_ORIGIN=https://accesspulse.online` so one-time account links use the public application origin; configure `API_PUBLIC_ORIGIN` and the web build-time `NEXT_PUBLIC_API_URL` for the deployed API origin.
- Verify the AccessPulse sending domain, From identity, bounce handling, and real verification/reset delivery with the configured email provider. SMS sender registration and real OTP delivery remain a separate external requirement.

## C. Requires cloud or network configuration

- Deploy immutable image digests on the selected platform and configure autoscaling/resource ceilings.
- Deny worker egress to private, link-local, metadata, and control-plane ranges; allow only required service endpoints and public HTTP(S).
- Apply the documented Chromium seccomp profile, non-root UID, no privileged mode, read-only root filesystem, bounded `/tmp`, memory/CPU limits, and pod/container isolation.
- Private object bucket with public access blocked, least-privilege IAM, encryption, versioning decision, lifecycle policy, and recovery monitoring.
- Managed database backups/PITR, Redis persistence policy, multi-zone requirements, and tested provider restore procedures.
- Trusted proxy hop count, exact public origins, HTTPS/HSTS, WAF/load-balancer request-size ceilings, and health probes.
- Outbound allowlisting for email/SMS gateways and provider delivery/verification-abuse alerting.

## D. Requires human, legal, or business decision

- Privacy policy, terms, data-processing terms, retention promises, erasure handling, and incident notification process.
- Final accessibility product wording and legal review; no automated compliance/certification claims.
- Stripe pricing, refunds, trials, tax, grace period, and support policy.
- Recovery point/recovery time objectives, on-call ownership, escalation contacts, and launch rollback authority.
- Manual keyboard/screen-reader acceptance and customer support readiness.

## Launch blockers

The application must not be called publicly launched until sections B–D have named owners and evidence. The immutable-image Trivy release gate is complete for this repository checkpoint. Production domain/TLS, managed data services, worker egress firewall, live Stripe setup, secret manager, monitoring/alerts, legal policies, backup schedule, and a cloud restore drill remain blockers.
