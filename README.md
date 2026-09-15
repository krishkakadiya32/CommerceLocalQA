# AccessPulse

AccessPulse is a web-first, multi-tenant SaaS foundation for continuously monitoring customer-owned public websites for automatically detectable accessibility issues, reproducible evidence, fixes/regressions, and manual review.

> **Important:** Automated testing catches only a subset of accessibility problems. AccessPulse is not a compliance certificate and does not prove ADA, EAA, or WCAG compliance. A complete assessment requires knowledgeable human evaluation.

This repository implements M0 through M9, including secure orchestration, bounded same-origin Playwright/axe crawling, dashboards/manual review, private evidence storage, Organization-scoped Stripe entitlements, and provider-neutral production/release hardening. Repository completion is not a public production launch.

## Account verification and delivery

New accounts receive a limited session and must verify email before organization or product APIs are available. Development and tests use an in-memory delivery adapter that has no HTTP token/OTP inspection endpoint and is never registered in production. Production startup requires an HTTPS email gateway URL, bearer credentials, a sender identity, and a separate 32+ character `AUTH_CHALLENGE_SECRET`; see `.env.production.example`. SMS settings may be omitted when phone verification is intentionally unavailable; phone verification then fails closed with a delivery-unavailable response.

The provider-neutral gateway contract is a server-to-server JSON `POST`: email receives `{from,to,subject,text}` and SMS receives `{from,to,text}`. Requests use Bearer authorization, `application/json`, `User-Agent: AccessPulse/1.0`, and a ten-second timeout. Development/test defaults to `MESSAGE_DELIVERY_MODE=memory`; set it explicitly to `http` with all gateway settings to exercise real delivery locally. Production rejects memory mode. Provider domain/sender verification and real delivery acceptance are external deployment requirements. Verification links expire after 60 minutes by default; mobile OTPs expire after 10 minutes and permit five failed attempts. `WEB_ORIGIN` is the authoritative, environment-specific origin for verification and password-reset links: use `http://localhost:3000` locally and `https://accesspulse.online` for the intended production domain.

The Contact/Support form uses the same server-side email provider and requires a real `SUPPORT_EMAIL` recipient. If it is empty or provider delivery fails, the API returns a structured unavailable response and the UI does not show a success state. Support request contents are not persisted or logged by AccessPulse.

## Prerequisites

- Node.js 22 or newer
- pnpm 11.19 or newer (`corepack enable` then `corepack prepare pnpm@11.19.0 --activate`)
- Docker Desktop or Docker Engine with Compose

## First-time setup

From the repository root:

```bash
cp .env.example .env
pnpm install
pnpm --filter @accesspulse/worker exec playwright install chromium
pnpm docker:up
pnpm db:migrate
pnpm build
pnpm dev
```

On PowerShell, replace the first command with:

```powershell
Copy-Item .env.example .env
```

Open the web app at <http://localhost:3000>. The API liveness endpoint is <http://localhost:4000/health/live>. MinIO's development console is <http://localhost:9001>; its credentials in `.env.example` are local-only. `minio-init` creates `accesspulse-local` reproducibly and explicitly disables anonymous access.

Create an account in the web app, then create or select an organization. Passwords use versioned scrypt hashing. Authentication uses opaque, revocable database sessions whose raw tokens are kept only in HTTP-only SameSite cookies. State-changing browser requests require the configured `WEB_ORIGIN`.

Add a Site from the authenticated workspace. AccessPulse stores its canonical HTTP/HTTPS origin, rejects local/private destinations, and can issue a one-time-disclosed meta-tag challenge. Add the displayed tag to the public home page and use **Check verification**. Verification fetches only bounded HTML through the shared SSRF-safe, redirect-validating, DNS-pinned network layer.

Once a Site is verified, **Run scan** creates an idempotent job. The worker validates identifiers, budgets, tenant relationships, leases, and every browser destination, then uses isolated Chromium and axe-core across a bounded same-origin crawl. It extracts links without clicking and never submits forms or uses customer credentials.

For each successfully scanned public page, the worker may store one fixed-viewport PNG screenshot in the private S3-compatible bucket. Screenshot storage is optional: failures do not discard axe findings. The UI requests a new tenant-authorized five-minute URL whenever evidence is opened; no public or permanent artifact URL exists.

Stop applications with `Ctrl+C`, then stop local infrastructure with:

```bash
pnpm docker:down
```

## Validation commands

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm db:validate
docker compose config
```

M9 release gates additionally run:

```bash
pnpm install --frozen-lockfile
pnpm security:secrets
pnpm security:dependencies
pnpm docker:production:config
pnpm backup:restore-drill
git diff --check
```

Run all services during development with `pnpm dev`, or one at a time with `pnpm dev:web`, `pnpm dev:api`, and `pnpm dev:worker`.

Database-backed API integration tests require the local PostgreSQL container and current migrations:

```bash
pnpm docker:up
pnpm db:migrate:deploy
pnpm test
```

## M1 API

- `POST /v1/auth/signup`, `POST /v1/auth/login`, `POST /v1/auth/logout`
- `GET /v1/auth/session`, `POST /v1/auth/active-organization`
- `POST|GET /v1/organizations`
- `GET|PATCH|DELETE /v1/organizations/:organizationId` (`DELETE` archives)
- `GET|POST /v1/organizations/:organizationId/memberships`
- `PATCH|DELETE /v1/organizations/:organizationId/memberships/:membershipId`
- `GET /v1/organizations/:organizationId/sites`
- `GET /v1/organizations/:organizationId/sites/:siteId`

All routes except explicitly public health/signup/login routes require a valid session. Organization routes additionally resolve current membership and declared roles in centralized guards. A foreign tenant identifier returns a structured 404; an authenticated member without a required role receives 403.

## M2 Site API

- `POST|GET /v1/sites`
- `GET|PATCH|DELETE /v1/sites/:siteId` (`DELETE` archives)
- `GET|POST /v1/sites/:siteId/verification`
- `POST /v1/sites/:siteId/verification/check`

These endpoints do not accept organization scope from the browser. They use the session's active organization, revalidate membership/role server-side, and scope every database lookup by `organizationId`. Site origins are immutable after creation; only the display name is patchable.

## M3 Scan API

- `POST /v1/sites/:siteId/scans` — requires `Idempotency-Key`, returns 202.
- `GET /v1/sites/:siteId/scans` — latest 50 tenant-scoped records.
- `GET /v1/scans/:scanId` — tenant-scoped current state.

The request body may optionally lower `maximumPages` or `maximumCrawlDepth`; it cannot raise server ceilings. The API requires current Site verification, validates the destination, persists the trusted budget, and publishes a deterministic BullMQ job. Worker retries and duplicate delivery cannot restart terminal Scans.

## M4 single-page scanner

`GET /v1/scans/:scanId` includes the bounded scanned-page outcome and minimized current-scan axe findings. Chromium uses request-stage interception, same-origin-only subresources, DNS validation/pinning, and the trusted M3 request/redirect/byte/time limits. Install the pinned browser revision with the first-time command above; production images should do this during image construction and apply independent internal/metadata network egress denial.

Automated testing detects only a subset of accessibility issues. Human evaluation is required for a complete assessment. A completed scan is not ADA, EAA, or WCAG certification.

## M5 crawl and issue API

- `GET /v1/sites/:siteId/issues` — paginated, tenant-scoped issues with optional `status`, `impact`, `rule`, and `route` filters.
- `GET /v1/issues/:issueId` — tenant-scoped issue and latest 50 minimized occurrences.
- `PATCH /v1/issues/:issueId` — owner/admin-only strict `ignore` or `unignore` action.

M5 crawls same-origin links with the persisted page/depth/concurrency/runtime budgets. Fragments and known tracking parameters are removed for deduplication; meaningful query parameters remain. Coverage counters identify partial scans. Missing findings become fixed only after a complete, compatible scan successfully revisits the exact route. Partial, incompatible, failed, budget-exhausted, and unvisited-route scans never produce a fixed transition.

## M6 dashboard and manual-review API

- `GET /v1/dashboard` — active-organization aggregate counts and bounded recent scans.
- `GET /v1/sites/:siteId/dashboard` — Site summary, latest scan, issue states, and manual progress.
- `GET /v1/sites/:siteId/scans?page=1&limit=20` — paginated history and lifecycle counters.
- `GET /v1/sites/:siteId/manual-checks` — initializes/returns the versioned human checklist.
- `PATCH /v1/manual-checks/:manualCheckId` — updates controlled review state and bounded notes.

The M6 UI separates axe-generated automated findings from human checklist results. Ignoring is a workflow state, not a fix. Counts and trends are AccessPulse workflow information—not a legal or standards-compliance score.

## M7 private evidence API

- `GET /v1/artifacts/:artifactId/access` — tenant-scoped safe metadata and a short-lived object-specific GET URL.
- `DELETE /v1/artifacts/:artifactId` — owner/admin-only idempotent evidence deletion.
- `POST /v1/organization-erasure` — owner-only active-organization erasure requiring `{ "confirmation": "ERASE ORGANIZATION" }`; blocked while scans are active.

The worker accepts only server-generated PNG screenshots up to 1.5 MiB, one per page and 25 per scan. M8 plan entitlements set retained organization quota and retention, bounded again by the deployment hard ceiling. An hourly idempotent cleanup deletes expired database-owned objects. Provider lifecycle rules should mirror or exceed application retention as defense in depth.

The storage adapter supports S3, R2, MinIO, and compatible endpoints through `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, credentials, and path-style configuration. Production buckets must remain private with least-privilege identities, encryption, ACLs disabled where supported, and network/provider logs configured not to retain presigned query strings. Public screenshots may still contain information visible to any visitor; these privacy controls do not by themselves guarantee regulatory compliance.

After `pnpm build` and `pnpm docker:up`, run the real M7 acceptance flow with the production web app listening on port 3000. On Bash use `RUN_M7_FULL_E2E=true pnpm exec vitest run apps/e2e/src/m7.full-flow.integration.test.ts`; on PowerShell set `$env:RUN_M7_FULL_E2E='true'` before the Vitest command. It uses real Redis/BullMQ, Chromium, axe-core, PostgreSQL, and the private local MinIO bucket; its local fixture network allowance is dependency-injected only in the test.

## M8 billing and entitlements

- `GET /v1/billing` — safe current plan, status, trusted limits, and bounded usage.
- `POST /v1/billing/checkout` — owner/admin-only Checkout for a validated internal paid plan.
- `POST /v1/billing/portal` — owner/admin-only configured Stripe Customer Portal.
- `POST /v1/billing/webhooks/stripe` — public only by route declaration; requires a valid raw-body Stripe signature.

Set only Stripe test-mode values during local development: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, the three configured Price IDs, and fixed Checkout/portal return URLs. Do not put a publishable or secret Stripe value in `NEXT_PUBLIC_*`. A Free organization does not call Stripe. Checkout return pages are not authoritative; paid limits appear only after a verified `active` or `trialing` subscription webhook.

For local webhook forwarding, run the API and use Stripe CLI test mode, for example `stripe listen --forward-to localhost:4000/v1/billing/webhooks/stripe`, then place its temporary test webhook secret in the ignored `.env`. Automated tests use a deterministic fake provider plus cryptographically signed local fixture bodies. Set `RUN_STRIPE_TEST_MODE=true` only with an externally supplied `sk_test_...` key to run the gated no-charge Stripe connectivity test.

Scans are consumed when first accepted/queued and use a UTC calendar-month allowance. Idempotent retries do not consume twice. Site, active-scan, page/depth/concurrency, artifact quota, and retention limits all come from the server plan catalog. Payment failure/cancellation or downgrade applies Free/lower limits to future actions without deleting existing customer data.

## Database commands

- `pnpm db:generate` — regenerate the Prisma client.
- `pnpm db:validate` — validate schema/config without changing the database.
- `pnpm db:migrate` — create/apply a development migration after editing the schema.
- `pnpm db:migrate:deploy` — apply checked-in migrations in CI/release environments.

The default `.env.example` credentials are local-only placeholders. Never reuse them outside local development and never commit `.env`.

## Production release

Production images are defined in `docker/api.Dockerfile`, `docker/web.Dockerfile`, and `docker/worker.Dockerfile`. Validate the topology without using example values as real credentials:

```bash
docker compose --env-file .env.production.example -f docker-compose.production.yml config
docker build -f docker/api.Dockerfile -t accesspulse-api:local .
docker build --build-arg NEXT_PUBLIC_API_URL=https://api.accesspulse.online -f docker/web.Dockerfile -t accesspulse-web:local .
docker build -f docker/worker.Dockerfile -t accesspulse-worker:local .
```

For a release, inject secrets from a secret manager, take and verify a backup, run the API Dockerfile's `migrate` target once with `prisma migrate deploy`, roll out API/worker/web immutable digests, then require readiness and controlled smoke tests. Never run development migrations or reset production data. See the runbooks in `docs/runbooks/` and `docs/production-checklist.md`.

Production configuration requires HTTPS public/Stripe return origins, a 32+ character `SESSION_SECRET`, Redis-backed limits, non-local private S3 credentials, and an exact proxy-hop count. Stripe credentials and mapped Prices may be omitted for a free-only staging environment; paid checkout then fails closed as not configured. The secret HMACs limiter identities; authentication remains an opaque revocable database session. API readiness checks PostgreSQL, Redis, and the private bucket. Worker health reflects a fresh BullMQ-ready heartbeat file.

The web CSP forbids third-party scripts and `unsafe-eval`; current Next.js hydration requires `unsafe-inline` for generated script/style markup. A nonce-based CSP is a documented follow-up. Scanner workers additionally require infrastructure egress denial and Chromium-compatible seccomp/resource isolation; application SSRF checks alone are not sufficient.

Use only Stripe test mode in automated acceptance. Live Products/Prices, webhook signing, Portal/tax decisions, domain/TLS, managed data services, egress firewall, secret manager, monitoring/alerts, legal policies, and a cloud restore drill remain external launch prerequisites.

## Repository map

- `apps/web` — Next.js UI.
- `apps/api` — NestJS API.
- `apps/worker` — BullMQ worker and bounded same-origin Playwright/axe crawler.
- `apps/e2e` — explicitly gated real-infrastructure milestone acceptance tests.
- `packages/db` — Prisma schema/client factory.
- `packages/shared` — shared schemas, queue contracts, constants, and errors.
- `packages/storage` — private S3-compatible artifact adapter, opaque keys, bounds, and integrity helpers.
- `packages/config` — shared strict TypeScript and ESLint configuration.
- `docs` — architecture, security model, data model, and testable MVP milestones.

Read `AGENTS.md`, `docs/architecture.md`, and `docs/security.md` before changing scan behavior.
