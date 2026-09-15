# AccessPulse architecture

## Client action plan export

The Evidence screen can prepare a branded, self-contained HTML report from one completed or partial scan. The report groups a bounded sample by page and rule, orders it by severity, and includes up to ten priority groups and six screenshots. It describes scan-time evidence and explicitly discloses partial coverage and sampling. It never substitutes current lifecycle totals for historical scan observations or claims human checks were performed.

`GET /v1/artifacts/:artifactId/export` authorizes the active tenant and reads a retained PNG through the existing storage adapter. Reads are limited to 1.5 MB and ten seconds, checked against stored size and SHA-256, and returned as a data URL without storage keys or signed URLs. The endpoint is tenant-rate-limited and inherits no-store headers. The client rechecks the active workspace before releasing an export; unmounting the report builder discards in-flight results. Downloaded reports intentionally retain embedded evidence independently of server retention. No public report service, external upload, new database table, or scanner policy change is introduced.

## Post-M9 account-security boundary

`User` owns sessions and single-use `AuthChallenge` rows. Raw link tokens and six-digit OTPs exist only while composing a provider message; PostgreSQL stores a purpose-bound HMAC-SHA-256 digest. Issuance supersedes older active challenges of the same purpose. Conditional transactional consumption makes replay and concurrent consumption fail closed.

Global authorization order is CSRF origin validation, session resolution, verified-account enforcement, tenant authorization, then distributed route limiting. A newly created unverified account may access only session status, profile correction, verification/recovery, and logout. Pre-migration accounts retain access under the explicit legacy flag but remain visibly unverified. `EmailSender` and `SmsSender` isolate delivery; production uses configured HTTPS gateways and development/test capture remains process-local.

## Product boundary

AccessPulse is a multi-tenant accessibility monitoring service for customer-owned public websites. Automated testing finds only a subset of accessibility problems. Results are evidence for remediation, not proof or certification of ADA, EAA, or WCAG compliance; a complete assessment requires knowledgeable human evaluation.

## Customer support delivery

`POST /v1/support` accepts a strictly bounded name, reply email, single-line subject, and plain-text message. The public endpoint is protected by the distributed IP rate limiter and sends only through the existing configured email gateway to `SUPPORT_EMAIL`. When that inbox or the delivery provider is unavailable, the API returns a structured 503 and the interface explicitly states that the message was not sent. Support message bodies are not written to the application database, logs, or audit records; logs retain only the correlation ID on delivery failure.

## System shape

AccessPulse is an end-to-end TypeScript pnpm monorepo with three deployable applications and four shared packages:

- `apps/web`: Next.js user interface and browser-facing server code.
- `apps/api`: NestJS HTTP API, authorization boundary, and scan orchestration.
- `apps/worker`: Node.js BullMQ consumer. A later milestone adds Playwright Chromium and axe-core scanning.
- `packages/db`: Prisma schema and PostgreSQL client.
- `packages/shared`: dependency-light constants, schemas, types, and structured error contracts.
- `packages/config`: shared TypeScript and ESLint configuration.
- `packages/storage`: provider-neutral private artifact interface and S3-compatible adapter.

PostgreSQL is the source of truth. Redis backs BullMQ. S3-compatible storage will hold bounded evidence artifacts. Stripe is the external subscription system. These integrations remain in the monorepo; no additional microservices are planned.

## Trust boundaries

1. Browser to web/API: all input is untrusted; authenticate, validate, authorize, and rate-limit.
2. API to database: every organization resource query must include tenant scope, directly or through a scoped parent.
3. API to queue: queue messages use identifiers, limits, and schema versions rather than secrets or arbitrary executable input.
4. Worker to public internet: URLs are hostile input and pass the SSRF controls in `security.md` before navigation and after every redirect/request destination change.
5. Worker to object storage: evidence is size/type bounded and addressed by opaque keys.
6. Stripe/webhooks: verify signatures before state changes and make event processing idempotent.

## Request and scan flow

The web app calls the API. The API validates input, determines the authenticated organization membership, performs an explicitly tenant-scoped query, and creates a queued `Scan`. A worker leases the job and, in a later milestone, crawls same-origin public pages within stored limits. It persists pages, issue fingerprints, occurrences, and bounded evidence. The API serves organization-scoped history and lifecycle views.

## Operational conventions

- UTC is used internally; timestamps are displayed in a user's locale only at the UI edge.
- External failures use stable structured error codes and safe messages.
- Logs are structured and redact credentials, cookies, authorization headers, URLs containing user info, and signed query values.
- Queue jobs are idempotent and retryable; database uniqueness constraints prevent duplicate occurrences.
- Health endpoints distinguish liveness from dependency readiness.
- Configuration is environment-driven and validated at process startup.

## Deployment and scaling

Web, API, and worker are independently deployable containers. API instances remain stateless. Workers scale horizontally under global and per-organization concurrency controls. PostgreSQL migrations run as a release step, never implicitly from every application instance.

## Authentication and active tenant (M1)

AccessPulse uses first-party email/password authentication. Passwords are hashed with versioned scrypt parameters and a unique random salt; plaintext passwords are never retained. Successful authentication creates an opaque 256-bit random session token. Only its SHA-256 digest is stored in PostgreSQL. The raw token exists only in an HTTP-only, SameSite cookie and can be revoked independently on logout.

The database session may reference an active organization for workspace switching, but every request revalidates current membership. Active organization state is a convenience, never authorization evidence. Unsafe cookie-authenticated requests must carry an allowlisted browser `Origin`.

The API uses global authentication and tenant-authorization guards. Public routes are explicitly annotated. Tenant routes declare required roles as metadata and resolve membership before controller code runs. Services still perform tenant-scoped database mutations so guards are not the sole isolation layer.

Membership mutations retain Serializable isolation and retry the entire database-only transaction up to five times on Prisma's confirmed-abort `P2034` conflict or its PostgreSQL adapter's `TransactionWriteConflict` with SQLSTATE `40001`. Each attempt repeats authorization and final-owner checks; audit writes roll back with the attempt. Other failures are not replayed. Exhausted conflicts return a structured, retryable `TRANSACTION_BUSY` response. No network side effects belong inside this retry boundary.

## Sites and ownership verification (M2)

The `/v1/sites` API derives organization scope only from the authenticated session's active organization. The global tenant guard revalidates membership and declared roles before controllers run, and every Site/verification query also includes `organizationId`. Site IDs never select a row outside that scope.

Site inputs are reduced to a canonical origin: HTTP/HTTPS scheme is preserved, hostnames are normalized by the platform URL parser, default ports disappear, and paths, queries, and fragments are discarded. Credentials, local hostnames, and non-public literal addresses are rejected. A Site origin is immutable in M2; changing ownership scope requires archiving it and creating another Site.

Ownership uses one HTML meta-tag method. A new request rotates pending challenges and returns a 256-bit random token once. PostgreSQL retains only its SHA-256 digest. Pending challenges expire after 24 hours; successful proof is trusted for 180 days and then lazily transitions to expired on Site access. Verification reads only the bounded public home-page HTML and never crawls, submits forms, or stores the document.

The reusable shared network module resolves every destination, rejects the complete non-public address set, denies a hostname if any answer is unsafe, and pins the connection to a checked answer while preserving the original TLS/Host name. Redirects are manual, capped, and fully revalidated. Ownership redirects additionally require the same hostname and forbid HTTPS downgrade. M3 extends this foundation with browser subrequest interception and deployment egress enforcement.

## Scan orchestration (M3)

`POST /v1/sites/:siteId/scans` derives its organization from the authenticated active workspace, requires owner/admin role, rechecks current Site verification, validates the destination, derives an entitlement-backed budget, and creates a queued Scan. Clients must supply an opaque `Idempotency-Key`; `(organizationId, siteId, idempotencyKey)` is unique. PostgreSQL advisory locks serialize active-limit checks per organization and Site. Client inputs may reduce page/depth limits but cannot increase server ceilings.

After commit, the API publishes a versioned identifier-and-budget job to `accessibility-scans`. The deterministic BullMQ ID `scan-<scanId>` deduplicates producer retry. Jobs contain organization, Site, Scan, schema version, and the exact persisted budget—never authentication or verification material. Queue publication has three bounded attempts with exponential backoff and finite result retention. A request whose publish fails remains queued with `enqueuedAt = null`; retrying the same idempotency key republishes the same Scan. A durable transactional outbox remains a production-hardening opportunity.

The worker loads Scan and Site by the full `(scanId, siteId, organizationId)` relationship, compares the payload budget with the persisted snapshot, and atomically claims only `queued` or expired-lease `running` rows. A random lease token prevents an old worker from completing after another worker recovers the lease. Terminal rows are never restarted. M3 resolves and validates the origin, then completes orchestration without fetching pages, launching a browser, or running axe-core.

State transitions are controlled: `queued -> running -> completed|failed`. `cancelled` and `partial` remain modeled for later controlled workflows but have no client mutation endpoint in M3. `createdAt`, queue/publication/start/finish/complete/failure timestamps, attempt count, lease, and allowlisted `errorCode` provide reproducible state. Worker audit records have no acting user; request/queue records retain the authenticated actor.

### Trusted MVP scan budget

The M3 entitlement abstraction supplies at most 25 pages, depth 2, three redirects, 120 seconds total runtime, 15 seconds per page, 2 MiB per response, 50 requests per page, crawler concurrency 2, one active Scan per Site, and five per organization. The complete snapshot is persisted and carried to M4. Stripe is not consulted until M8, when the entitlement provider can change without rewriting orchestration.

## Bounded single-page scanning (M4)

The M3 worker claim now runs one `PlaywrightSinglePageScanner` against the verified Site origin. Each job launches a fresh headless Chromium process, creates an isolated context with no persisted cookies or credentials, installs request-stage Chrome DevTools Protocol interception, loads only the starting document, injects axe-core after bounded `DOMContentLoaded` readiness plus a 250 ms settle period, and closes page, context, and browser in `finally`.

The worker consumes only the persisted M3 budget. Total lifecycle, navigation, requests, redirects, response bytes, and browser actions are bounded. It extends its database lease every third of the lease duration, capped at ten seconds. Heartbeats and terminal writes require the current lease token, and finding persistence plus completion occurs in one transaction.

M4 persists one `ScannedPage`, axe-supplied issue metadata, and one minimized occurrence per deterministic page/rule/target fingerprint. It stores no page body. M7 adds an optional bounded screenshot without changing whether accessibility findings succeed. A completed scan means pages loaded and axe finished; it is not a complete accessibility assessment or compliance certificate.

## Same-origin crawl and issue lifecycle (M5)

M5 wraps the M4 page scanner in a bounded breadth-first crawler. It starts at the verified Site URL, extracts anchor destinations from rendered DOM without clicking, resolves them against the final page URL, and admits only canonical same-origin HTTP(S) URLs. Crawl keys remove fragments, default ports, hostname case/trailing dots, and only known tracking parameters. Meaningful query parameters and path semantics remain intact. Exact conservative route/query patterns exclude sign-out, account/admin, password-reset, destructive checkout/cart, delete/remove, unsubscribe, and authentication callback actions.

The queue is bounded to ten times the page budget, each page exposes at most 100 discovered anchors, and work runs in batches no larger than the trusted concurrency. Page failures are retained and crawling continues when safe. A scan is coverage-complete only when the admitted queue drains, every attempted page completes, and no page, discovery, page-count, or runtime budget is exhausted.

Issue reconciliation is one lease-owned database transaction. Positive observations create `open`, keep active states, change `fixed` to `regressed`, and leave `ignored` ignored while adding an occurrence. Absence can change `open`/`regressed` to `fixed` only when current and last-seen scans are completed and coverage-complete, scanner/fingerprint/crawl-scope versions match, page/depth budget scope matches, and the issue's exact normalized route completed successfully. Partial, failed, cancelled, budget-exhausted, incompatible, and unvisited-route scans never mark issues fixed.

## Dashboard and manual review (M6)

M6 adds bounded, server-computed aggregate read models at `/v1/dashboard` and `/v1/sites/:siteId/dashboard`; the browser never downloads unbounded tenant records to compute counts. Scan history and issue queries are paginated and strictly filtered/sorted from allowlists. Scan rows persist new/fixed/regressed counters at worker finalization so history remains reproducible rather than inferred later from mutable issue state.

Manual review uses the versioned shared checklist definition. The API lazily and idempotently materializes one row per organization, Site, checklist version, and key. All roles may view and record human review; issue ignore/restore and Site/scan management remain owner/admin actions. Manual results never change automated lifecycle state and are never combined into a compliance score.

## Private evidence artifacts (M7)

The worker optionally captures one 1280×720 PNG viewport screenshot per successfully scanned public page after axe and link discovery. It never captures a full page, authenticates, or interacts with forms. The 1.5 MiB image ceiling is checked before persistence. Screenshot capture or storage failure is recorded as an artifact failure and never discards valid findings.

`packages/storage` owns an S3-compatible adapter. Objects use two random UUID path components, private ACL-free writes, a fixed `image/png` content type, bounded bodies, and SHA-256 metadata. PostgreSQL stores the immutable tenant/Site/Scan/page relationship and opaque key; it never stores credentials or signed URLs. The API authorizes an artifact ID through the active organization before creating an object-specific five-minute GET URL.

An upload first creates pending metadata inside quota checks, then uploads and marks it available. Failed uploads remove the pending row and best-effort delete the opaque key. This avoids exposing partial objects; periodic provider inventory reconciliation remains an operational defense for failures between provider success and process termination. An hourly worker task claims expired rows, deletes only database-owned keys, and tombstones metadata. Provider lifecycle rules are recommended as a second layer.

The artifact boundary permits one screenshot per page, 25 per scan, and at most 1.5 MiB each. M8 supplies plan-specific organization quota and retention through this boundary, with a separate deployment hard ceiling. Organization erasure is owner-only, requires the exact confirmation phrase, blocks while scans are active, deletes database-owned objects, clears active session pointers, removes tenant application data, and retains only an inaccessible organization/audit tombstone.

## Stripe subscriptions and entitlements (M8)

Billing belongs to an Organization. The API wraps Stripe behind one provider interface; controllers accept only the internal `starter`, `growth`, or `agency` keys and map them to configured Price IDs server-side. A PostgreSQL uniqueness constraint, organization advisory lock, and Stripe idempotency key keep one customer mapping under concurrent Checkout requests. Free Organizations need no Stripe customer.

Checkout and Customer Portal return URLs are fixed configuration. Browser redirects are UX only: neither a success URL nor `checkout.session.completed` grants paid access. Only signature-verified subscription events can establish `active` or `trialing` paid state. The webhook uses the exact raw body, stores a payload hash rather than the payload, and records each Stripe event ID once in the same transaction as subscription/audit changes.

Event timestamps are monotonic per subscription. A received event older than or equal to the last applied distinct event is durably acknowledged but cannot overwrite newer state; later subscription events reconcile it. Unsupported events are acknowledged and retained as minimal receipts. This is conservative under same-second ambiguity and prevents stale downgrades/upgrades from becoming authoritative.

The shared plan catalog produces trusted Site, scan, crawl, and artifact limits. The API snapshots scan budgets at acceptance. A UTC calendar-month Scan is consumed when its idempotent request first creates the queued row; organization/Site advisory locks serialize allowance and active-scan checks. Site limits count non-archived rows under an organization lock. The worker resolves storage quota/retention from current subscription state at upload time, bounded again by deployment hard ceilings.

Only `active` and `trialing` paid subscriptions receive paid limits. `past_due`, `unpaid`, `cancelled`, `incomplete`, `incomplete_expired`, `paused`, missing, or unknown-price state receives Free limits for new usage while existing Sites, findings, reviews, scans, and artifacts remain readable and are never erased. Downgrades block new over-limit resources but never delete existing data.

## Production hardening (M9)

Web, API, and worker ship as separate multi-stage, non-root images. API and worker runtime filesystems are read-only apart from bounded temporary storage; the worker installs only Chromium, launches the full Chromium channel with its Linux sandbox enabled, and runs as the unprivileged `node` user. The local production-like profile uses the root-owned SUID helper and only the namespace/chroot/identity-drop capabilities required by Docker Desktop. Production Linux should prefer unprivileged user namespaces and a Chromium-compatible seccomp profile, verified by an actual browser launch, rather than retaining those capabilities. Migrations use a separate release target and `prisma migrate deploy` before application rollout.

Abuse-sensitive routes use a Redis-backed fixed-window limiter after authentication/tenant resolution where applicable. Rate-limit identities are HMACed and shared across API replicas; Redis failure closes only protected mutations rather than silently reverting to process-local state. Trusted-proxy hops and the single credentialed web origin are explicit configuration.

Liveness proves only that the process responds. Readiness checks PostgreSQL, Redis, and the configured private artifact bucket without exposing dependency details. Worker readiness is a fresh file written only after BullMQ reports ready. SIGTERM stops new BullMQ claims, waits for active work within a bounded deadline, stops maintenance/lease work, and closes database/queue resources.

Queued Scans with `enqueuedAt = null` are a durable reconciliation set. A bounded API maintenance loop republishes their versioned payload with the existing deterministic job ID, then conditionally stamps/audits publication. Concurrent reconciliation or producer retry cannot create another Scan or another usage charge.

HTTP logs use correlation ID, safe path without query, status, duration, and organization ID where resolved. Scanner logs retain safe identifiers/failure categories. Secrets, credentials, signatures, signed URLs, raw evidence, and query values remain excluded. External telemetry is an optional deployment sink for these allowlisted events rather than a credentialed repository dependency.

## Deferred decisions

- Production S3-compatible provider and plan-specific evidence retention tiers.
- Final Stripe price amounts, tax configuration, and production Customer Portal configuration.
- Production deployment platform and observability vendor; M9 supplies provider-neutral containers and contracts, not a public deployment.

Changing a deferred decision must preserve the trust boundaries and update these docs.
