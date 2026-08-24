# AccessPulse

AccessPulse is a web-first, multi-tenant SaaS foundation for continuously monitoring customer-owned public websites for automatically detectable accessibility issues, reproducible evidence, fixes/regressions, and manual review.

> **Important:** Automated testing catches only a subset of accessibility problems. AccessPulse is not a compliance certificate and does not prove ADA, EAA, or WCAG compliance. A complete assessment requires knowledgeable human evaluation.

This repository implements M0 through M5, including secure orchestration, bounded same-origin Playwright/axe crawling, and conservative automated issue lifecycle management.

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

Open the web app at <http://localhost:3000>. The API liveness endpoint is <http://localhost:4000/health/live>. The worker consumes the versioned identifier-only job contract and crawls only bounded eligible pages on the verified origin.

Create an account in the web app, then create or select an organization. Passwords use versioned scrypt hashing. Authentication uses opaque, revocable database sessions whose raw tokens are kept only in HTTP-only SameSite cookies. State-changing browser requests require the configured `WEB_ORIGIN`.

Add a Site from the authenticated workspace. AccessPulse stores its canonical HTTP/HTTPS origin, rejects local/private destinations, and can issue a one-time-disclosed meta-tag challenge. Add the displayed tag to the public home page and use **Check verification**. Verification fetches only bounded HTML through the shared SSRF-safe, redirect-validating, DNS-pinned network layer.

Once a Site is verified, **Run scan** creates an idempotent job. The worker validates identifiers, budgets, tenant relationships, leases, and every browser destination, then uses isolated Chromium and axe-core across a bounded same-origin crawl. It extracts links without clicking and never submits forms or uses customer credentials.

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

## Database commands

- `pnpm db:generate` — regenerate the Prisma client.
- `pnpm db:validate` — validate schema/config without changing the database.
- `pnpm db:migrate` — create/apply a development migration after editing the schema.
- `pnpm db:migrate:deploy` — apply checked-in migrations in CI/release environments.

The default `.env.example` credentials are local-only placeholders. Never reuse them outside local development and never commit `.env`.

## Repository map

- `apps/web` — Next.js UI.
- `apps/api` — NestJS API.
- `apps/worker` — BullMQ worker and bounded same-origin Playwright/axe crawler.
- `packages/db` — Prisma schema/client factory.
- `packages/shared` — shared schemas, queue contracts, constants, and errors.
- `packages/config` — shared strict TypeScript and ESLint configuration.
- `docs` — architecture, security model, data model, and testable MVP milestones.

Read `AGENTS.md`, `docs/architecture.md`, and `docs/security.md` before changing scan behavior.
