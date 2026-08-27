# AccessPulse production checklist

This checklist distinguishes repository evidence from external launch work. Repository completion is not a public deployment and automated accessibility results are not a compliance certificate.

## A. Verified automatically

- Frozen pnpm install, format, lint, strict typecheck, tests, build, and Prisma validation.
- Checked-in migrations apply with `prisma migrate deploy` and report current status.
- API/web/worker production images build as non-root multi-stage images.
- Runtime images apply available Debian security updates and remove npm/corepack; the release CI must still run its fresh Trivy critical/high gate against the exact immutable image digests.
- Redis-backed abuse limits, strict CORS/CSRF, session cookie flags, security headers, liveness/readiness, graceful shutdown, and stranded-scan reconciliation tests.
- Cross-tenant, SSRF/browser, artifact, erasure, and Stripe webhook regression suites.
- Repository/current-history secret pattern scan, dependency audit, controlled restore drill, and production-like fixture flow.

## B. Requires external credential or account

- Production PostgreSQL, Redis, and private S3/R2 credentials in a secret manager.
- Stripe live-mode Products/Prices, restricted secret key, webhook endpoint/signing secret, Customer Portal, and a tax configuration decision.
- Error monitoring/log/metric sink credentials and tested alert delivery.
- DNS provider and TLS certificate/proxy credentials.

## C. Requires cloud or network configuration

- Deploy immutable image digests on the selected platform and configure autoscaling/resource ceilings.
- Deny worker egress to private, link-local, metadata, and control-plane ranges; allow only required service endpoints and public HTTP(S).
- Apply the documented Chromium seccomp profile, non-root UID, no privileged mode, read-only root filesystem, bounded `/tmp`, memory/CPU limits, and pod/container isolation.
- Private object bucket with public access blocked, least-privilege IAM, encryption, versioning decision, lifecycle policy, and recovery monitoring.
- Managed database backups/PITR, Redis persistence policy, multi-zone requirements, and tested provider restore procedures.
- Trusted proxy hop count, exact public origins, HTTPS/HSTS, WAF/load-balancer request-size ceilings, and health probes.

## D. Requires human, legal, or business decision

- Privacy policy, terms, data-processing terms, retention promises, erasure handling, and incident notification process.
- Final accessibility product wording and legal review; no automated compliance/certification claims.
- Stripe pricing, refunds, trials, tax, grace period, and support policy.
- Recovery point/recovery time objectives, on-call ownership, escalation contacts, and launch rollback authority.
- Manual keyboard/screen-reader acceptance and customer support readiness.

## Launch blockers

The application must not be called publicly launched until sections B–D have named owners and evidence. In particular: a clean/approved final Trivy report for the immutable release images, production domain/TLS, managed data services, worker egress firewall, live Stripe setup, secret manager, monitoring/alerts, legal policies, backup schedule, and a cloud restore drill remain blockers.
