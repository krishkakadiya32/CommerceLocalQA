# AccessPulse MVP plan

## Post-M9 — Account security

Status: implemented. Additive email verification, profile/mobile verification, password recovery/change, and session management preserve the M0-M9 scanner, billing, storage, and tenant boundaries. External production email/SMS onboarding and delivery acceptance remain deployment gates.

Each milestone ends with lint, typecheck, relevant unit/integration tests, and updated documentation. Automated results always retain the product disclaimer: they are not compliance certification and require knowledgeable human evaluation.

## M0 — Architecture and workspace foundation

Deliver the monorepo, three application skeletons, shared config/types/database packages, Prisma domain schema, PostgreSQL/Redis Docker Compose, environment example, CI, and exact developer instructions.

Tests: clean install, build, lint, typecheck, unit tests, Compose config/startup, and Prisma validation/migration.

## M1 — Identity and tenant-safe API

Status: implemented. Email/password authentication uses scrypt hashes and revocable opaque database sessions; centralized guards enforce membership and roles, with database-backed cross-tenant tests.

Implement authentication/session choice, organization creation, memberships/RBAC, active tenant context, structured error envelope, audit logging, and tenant-scoped repositories.

Tests: role matrix plus cross-tenant read/write integration tests for every endpoint introduced.

## M2 — Sites and ownership verification

Status: implemented. Active-organization-scoped Site CRUD uses canonical public origins, soft archival, centralized roles, HTML meta-tag ownership challenges, expiring verification trust, safe audit events, and a DNS-pinned SSRF-safe fetch foundation. DNS/file verification remain out of scope.

Tests: URL normalization, ownership flows, tenant isolation, hostile input, and expiry.

## M3 — Scan orchestration and SSRF policy

Status: implemented. Verified Sites can create tenant-scoped, idempotent Scan records with trusted budget snapshots; the API publishes deterministic BullMQ jobs and the worker exercises lease-safe orchestration state transitions without browsing or axe-core. The expanded URL/DNS policy, same-origin helpers, future browser interception contract, and egress guidance form the M4 security gate.

Tests: comprehensive table-driven IPv4/IPv6/encoding/metadata/DNS rebinding/redirect cases, queue retries, state transitions, and tenant mismatch rejection.

## M4 — Bounded single-page scanner

Status: implemented. The lease-safe worker launches isolated Playwright Chromium, enforces request-stage SSRF/same-origin interception and trusted budgets, runs axe-core on one rendered starting page, and persists minimized deterministic findings and page outcomes. No crawling or compliance claim is included.

Add Playwright Chromium and axe-core for verified public pages. Enforce navigation, request, byte, and runtime limits; block unsafe protocols and actions; store minimal sanitized evidence and scan/page records.

Tests: controlled local fixtures through an allowed test resolver, limit exhaustion, cleanup, partial failure, and deterministic axe result ingestion.

## M5 — Same-origin crawl and issue lifecycle

Status: implemented. The worker performs bounded breadth-first same-origin discovery with conservative route filtering, scans each eligible page through the M4 browser boundary, persists coverage, and reconciles versioned issue identities only under route-level comparable-scan rules. Tenant-scoped issue APIs support pagination, filters, ignore, and restore.

Add bounded same-origin discovery, route normalization, stable locator/evidence hashing, versioned fingerprints, occurrences, fixed/regressed transitions, ignored state, and comparable-scan safeguards.

Tests: crawl boundaries, deduplication, DOM reorder stability, lifecycle scenarios, and incomplete scans not marking fixes.

## M6 — Dashboard and manual review

Status: implemented. Tenant-scoped aggregate APIs power accessible organization/Site dashboards, bounded scan history and evidence views. A versioned deterministic human-review checklist remains separate from axe findings, with controlled reviewer states and audit-safe notes.

Build accessible organization/site dashboards, scan history, issue evidence and filters, ignore/restore actions, manual checklist, regressions, and clear limitations/disclaimer UI.

Tests: component/accessibility tests, tenant-aware server actions/API calls, empty/error/loading states, and end-to-end critical paths.

## M7 — Evidence storage, retention, and privacy

Status: implemented. Private S3-compatible storage uses opaque keys and bounded PNG screenshots, tenant-authorized short-lived GET URLs, server-side quotas, retention cleanup, explicit deletion, query redaction, and an owner-confirmed organization erasure workflow. Optional artifact failure never invalidates axe findings.

Integrate S3-compatible artifacts using opaque keys and authorized short-lived URLs. Add quotas, deletion, retention, query redaction, and organization erasure workflow.

Tests: cross-tenant artifact denial, content/size bounds, expiry, retention, and deletion.

## M8 — Stripe subscriptions and entitlements

Status: implemented. Organization billing uses a Stripe provider boundary, server-mapped plan catalog, Checkout/Customer Portal, raw-body signed and durably idempotent webhooks, conservative event ordering, and database-backed Site/scan/artifact entitlements. Only verified active/trialing subscriptions receive paid limits; billing failure or downgrade never deletes results.

Implement checkout/customer portal, signed idempotent webhooks, subscription state, plan entitlements, and server-enforced scan budgets. Billing failure must not erase customer results.

Tests: webhook signatures/replays/out-of-order events, tenant mapping, and entitlement limits.

## M9 — Production hardening and release

Status: complete for repository engineering and local release validation. This is not a public production launch. Production containers run non-root with read-only filesystems, distributed Redis limits and readiness/reconciliation are active, the controlled full-stack fixture flow passes, local backup/restore has been exercised, and the exact final API/web/worker/migration images pass the checked-in Trivy fixable Critical/High gate. External cloud, network-egress, live Stripe, monitoring, legal, and production-account evidence remain deployment gates.

Add production containers, migrations/release procedure, rate limits, CSP/CORS/CSRF controls, observability/redaction, backups/restore drill, dependency/container scanning, runbooks, and end-to-end deployment smoke tests.

Exit: security review findings resolved, operational alerts exercised, and product wording reviewed to avoid compliance claims.

## Risks and assumptions

- SSRF remains the highest technical risk; production egress filtering is required in addition to code checks.
- Browser workloads are untrusted and resource-heavy; hard budgets and process/container isolation are assumptions for production.
- Stable issue identity is heuristic; fingerprint versioning and human-visible evidence limit migration/regression errors.
- Axe coverage is incomplete by design; manual review is a first-class workflow, not a disclaimer-only afterthought.
- Auth provider, object-store vendor, deployment platform, retention periods, and Stripe price structure remain product decisions.
- M0 runs PostgreSQL and Redis locally. S3, Stripe, Playwright, axe-core, and the full scanner are deliberately deferred.
