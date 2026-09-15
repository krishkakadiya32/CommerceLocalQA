# AccessPulse security model

## Account verification and recovery

- Email verification/reset secrets use 256 bits of randomness. Mobile OTPs use cryptographically secure uniform six-digit generation. Only purpose-bound HMAC digests are persisted.
- Email tokens are single-use and expire after 60 minutes by default. OTPs expire after 10 minutes, permit five failures, and are invalidated when superseded.
- Redis actor/IP limits and per-account database cooldowns constrain resend abuse. Forgot-password responses are identical for known and unknown addresses.
- Email changes require the current password and retain the old address until verification. Email change and password reset revoke all sessions; password change preserves the current session and revokes the rest.
- Profile/session responses never include password hashes, challenge digests, raw tokens, OTPs, or session tokens. Delivery bodies are never logged and no production endpoint exposes development captures.
- Verification/reset links are built only from configured `WEB_ORIGIN`, preventing caller-controlled redirects.
- Message delivery defaults to process-local memory capture outside production, but developers may explicitly select `MESSAGE_DELIVERY_MODE=http` for real-provider testing. Production startup requires HTTP mode and complete HTTPS provider configuration; memory delivery is rejected. HTTP requests retain Bearer authorization, JSON content type, a stable `AccessPulse/1.0` User-Agent, and a ten-second timeout. Provider errors remain generic and message secrets are never logged.

## Non-negotiable controls

Never weaken SSRF or tenant-isolation controls to make a test pass. Public-page scanning only: do not submit forms, authenticate to sites, retain passwords, or crawl private account areas.

## SSRF defense in depth

The scanner must use a dedicated URL policy module shared by enqueue validation and worker navigation:

1. Parse with the platform URL parser and allow only `http:` and `https:`.
2. Reject URL credentials, malformed hosts, non-canonical ports where policy disallows them, and suspicious encodings.
3. Normalize internationalized hostnames and resolve all A/AAAA records with a controlled resolver.
4. Reject localhost names, loopback, unspecified, multicast, link-local, carrier-grade NAT, RFC1918/private, unique-local IPv6, IPv4-mapped private IPv6, documentation/reserved ranges, and cloud metadata destinations including `169.254.169.254` and provider-specific metadata hostnames.
5. Pin navigation to an approved resolved address where practical while retaining the original hostname for TLS/SNI and Host semantics. Re-check the connected peer where the runtime exposes it.
6. Resolve and validate again immediately before requests. A hostname is denied if any returned address is denied; short DNS TTLs are not trusted.
7. Disable automatic redirect trust. Validate the absolute destination URL and DNS answers at every redirect hop before following it, with a small redirect limit.
8. Intercept browser requests. Abort disallowed schemes and destinations, including subresources. Do not assume a safe top-level page implies safe subresources.
9. Crawl links same-origin by default, using normalized scheme/host/effective port. Cross-origin crawling is out of MVP scope.
10. Run workers with restricted network egress in production so application-layer mistakes cannot reach internal control planes.

The policy must have table-driven tests for IPv4, IPv6, unusual numeric encodings, redirects, mixed DNS answers, rebinding simulations, user-info URLs, and metadata endpoints.

### M2 verification fetch boundary

M2 implements the non-browser subset of this policy in `packages/shared/src/network-security.ts`. Site creation rejects unsafe syntax and literal destinations. Verification resolves all A/AAAA answers immediately before each request, rejects the whole destination when any answer is non-public, and uses a custom HTTP(S) lookup callback to pin the connection to an approved address. Automatic redirects are disabled: every hop is parsed, resolved, checked, and capped at three. Verification permits only same-host redirects and never permits HTTPS downgrade.

The verifier requests only `/`, accepts HTML/XHTML, stops after 512 KiB, and times out after eight seconds. It parses the document and retains no HTML. Tests inject an explicit resolver/transport with public synthetic answers; production policy is never changed to permit localhost fixtures. M3 must add Playwright request interception, connected-peer checks where exposed, more unusual-address cases, and production egress controls before scanning begins.

### M3 scan security gate and M4 browser contract

M3 separates URL treatment into two functions. Security normalization parses only HTTP(S), removes credentials/fragments, canonicalizes hosts/default ports, and rejects local/private syntax. Crawl deduplication additionally removes only known tracking parameters; it deliberately preserves duplicate path slashes and non-tracking query order because over-normalization can change page semantics. Same-origin equality compares canonical scheme, hostname, and effective port—not prefixes.

Before enqueue and again in the worker, all DNS answers must be public. Mixed public/private answers fail closed. Each redirect resolves again, so a public-first/private-second rebinding simulation is denied. The pinned transport disables address-family reselection, preserves TLS SNI/Host, caps redirects/time/bytes, and returns stable failure categories. Literal and resolved loopback, unspecified, RFC1918, CGNAT, link-local, multicast, reserved/documentation, unique-local IPv6, mapped private IPv6, metadata IPs, and provider metadata names are denied.

M4 must use `BrowserNetworkSecurityPolicy`/`SameOriginBrowserNetworkPolicy` before initial navigation, every document navigation, and every subrequest. It must block non-HTTP(S), cross-origin crawling/subrequests by default, unchecked redirects, downloads, form submission, destructive interactions, credentials/private areas, WebSockets and service-worker policy bypass where practical. Every allowed request requires fresh destination resolution/checking; browser-connected peer addresses should be compared when the runtime exposes them.

Application checks are defense in depth. Production workers should also run in an isolated network segment/container with egress rules that deny RFC1918, link-local, metadata/control-plane endpoints, and other internal ranges independently of application code. DNS and proxy configuration must not provide an alternate internal path.

### M4 Playwright enforcement

M4 implements the browser contract with Chrome DevTools Protocol `Fetch` interception at the request stage, rather than relying only on high-level Playwright routing. This pauses initial requests, redirect hops, documents, scripts, fetch/XHR, styles, images, fonts, and frames before dispatch. Every HTTP(S) destination is freshly resolved through the shared policy; any unsafe DNS answer fails closed. Chromium receives a host-resolver rule pinning the allowed Site hostname to the previously validated address, and proxy inheritance is disabled.

The M4 subresource policy is deliberately conservative: all subresources must be same-origin and public. Third-party CDNs, fonts, analytics, and images are blocked for now even when public. M5 may introduce an explicit public-subresource policy, but must not weaken address validation. Cross-origin main redirects, subframes, additional script/form-driven document navigations, non-GET/HEAD requests, authentication challenges, popups, downloads, WebSockets, service workers, file/FTP URLs, and unsupported protocols are blocked. No forms are submitted and no links or controls are clicked.

`Network.dataReceived` enforces an incremental aggregate transfer ceiling. Request and redirect counters are checked before continuation. Navigation uses bounded `DOMContentLoaded` rather than unbounded network-idle waiting, and total runtime includes browser launch and cleanup. Failure categories are allowlisted, including navigation/runtime/request/response/redirect limits, unsafe navigation, invalid content type, browser failure, and axe failure.

Browser controls are still defense in depth. Production deployment must deny internal/metadata egress outside the process and should isolate untrusted Chromium workloads at the container or sandbox boundary. Chromium patching is operationally critical.

## Resource limits

Each plan supplies server-side ceilings for pages, requests per page, crawl depth, redirects, concurrent pages, response bytes, artifact bytes, navigation time, page time, and total scan runtime. Client values may only reduce limits. Block downloads, WebSockets, service workers where practical, form submission, file URLs, and non-HTTP protocols. Abort scans cleanly when budgets expire.

M3 snapshots versioned ceilings in PostgreSQL and the queue job. Neither plan names nor arbitrary budget objects are accepted from the browser. M4 must consume that persisted snapshot and may only tighten it at runtime.

## Tenant isolation

- The authenticated user selects an active organization only through a current `Membership`.
- Every service method accepts organization context and every tenant query includes `organizationId` or traverses a parent constrained by it.
- Never fetch an object by globally unique ID and authorize it afterward; scope lookup and mutation atomically.
- Queue jobs carry `organizationId`, and workers compare it with the scan's persisted organization before work.
- Object-store keys include an opaque organization boundary and are exposed using short-lived signed URLs after authorization.
- Prisma extensions/repositories should make scoped access the default; integration tests attempt cross-tenant reads and writes for every resource family.
- Audit privileged and security-relevant changes without storing secret values.

## Input, authentication, and API safety

Validate all external input using shared schemas and reject unknown fields. Use secure, HTTP-only, same-site cookies if cookie sessions are selected; add CSRF protection to state-changing requests. Rate-limit authentication, scan creation, verification, exports, and webhooks. Set restrictive CORS, CSP, frame, content-type, and referrer policies. Verify site ownership before recurring or broad scans.

### M1 authentication and authorization policy

- Passwords use versioned scrypt hashes with random 128-bit salts and bounded input length. Authentication returns the same error for an unknown account and a wrong password.
- Session tokens contain 256 random bits. PostgreSQL stores only a SHA-256 digest, expiry, revocation state, and minimal activity metadata. Logout revokes the current session before clearing the cookie.
- Production cookies use the `__Host-` prefix plus `Secure`, `HttpOnly`, `SameSite=Lax`, and `Path=/`. Development uses the same controls except `Secure`, so localhost HTTP works.
- All unsafe methods require an exact match against configured allowed origins. CORS is allowlisted and credentialed; wildcard credential origins are forbidden.
- Public API routes are explicit. All other routes pass the global session guard. Tenant routes then pass the centralized membership/role guard.
- Foreign organization IDs and foreign child-resource IDs return a structured 404 to reduce enumeration. A current member who lacks the declared role receives a structured 403. Missing/invalid sessions receive 401.
- The active organization stored on a session is revalidated on every switch and use. It never replaces tenant scope in a query.
- Authentication endpoints are rate-limited. Production multi-instance deployments must move throttling state to a shared store during M9.
- Request bodies use strict allowlisted schemas. IDs, roles, ownership, audit metadata, and organization scope cannot be mass-assigned.

### M2 Site authorization policy

- `/v1/sites` never accepts `organizationId`; scope comes from the authenticated session and is revalidated through `Membership` on each request.
- Owners/admins create, update, archive, request, and check verification. Members have read-only Site and verification-summary access.
- Foreign Site and SiteVerification identifiers return the same structured 404 as absent resources.
- Verification tokens contain 256 random bits, are returned only when created, and are stored only as SHA-256 digests. Audit records contain IDs, method, expiry, and safe failure codes—not token content.

### M3 Scan authorization and idempotency policy

- Scan routes resolve the active organization through the centralized guard, then scope every Site/Scan query by `organizationId`.
- Foreign Site/Scan identifiers and foreign idempotency keys reveal no records and receive structured 404 responses.
- Current server-side `verifiedAt`, `verificationExpiresAt`, status, and archival state are checked at request time; stale UI state is irrelevant.
- Idempotency keys are tenant/Site scoped, validated, never authorization evidence, and not copied into audit metadata or worker logs.
- The queue payload is strict and rejects unknown/secret-bearing fields. Worker transition predicates include all three tenant identifiers plus state and lease token.

## Secrets and logging

Secrets live in a secret manager or local ignored `.env`, never source control. Logs use allowlisted structured fields. Redact authorization/cookie headers, tokens, passwords, Stripe signatures, storage credentials, and sensitive query parameters. Error responses expose a stable code, safe message, and correlation ID—not stack traces or arbitrary upstream bodies.

Public support requests use a strict bounded schema, reject control characters and multiline subjects, and are rate-limited by an HMAC-derived IP identity. They are sent only to the deployment-configured `SUPPORT_EMAIL` through the existing server-side email gateway. The browser never receives the support inbox or provider credentials, and the API never claims acceptance when delivery is unavailable.

## Data minimization and retention

Store URLs after removing fragments and user information. Avoid query strings unless required for route identity; redact known secret parameters. Do not store full HTML by default. Evidence should be the rule, bounded locator/evidence hash, small sanitized snippets, and optionally a tightly cropped screenshot. Define retention and deletion jobs before enabling artifacts in production.

M4 stores only an allowlisted opening-tag skeleton (maximum 1,000 characters), axe failure summary, normalized target, SHA-256 evidence hash, axe rule metadata/tags, and safe page counters. Element text, values, event handlers, URLs, arbitrary attributes, full documents, response bodies, cookies, headers, and screenshots are not persisted. Known sensitive query keys are redacted before page URLs are stored.

### M5 crawl boundary and lifecycle safety

M5 does not click discovered links. It reads bounded `a[href]` values and separately applies security URL validation, same-origin equality, crawl-key normalization, and conservative destructive/private route filters. Unsupported protocols, foreign origins, credentials, unsafe DNS destinations, popups, downloads, form actions, and non-GET/HEAD browser requests remain blocked by M4 interception. Every admitted page is independently validated immediately before navigation; admission is never proof that a later DNS answer is safe.

Coverage is security-relevant lifecycle evidence. Only a completed, fully drained, version-compatible crawl can use absence, and only for a route that completed successfully. This policy is centralized in the lifecycle helper and worker transaction. Ignore/unignore is the only client-controlled lifecycle mutation; fixed and regressed remain scanner-controlled. Production workers still require independent egress denial for internal, private, and metadata networks because application controls are defense in depth.

### M6 dashboard, evidence, and manual-review safety

Dashboard aggregates, scan history, issues, occurrences, and manual checks always derive organization scope from the authenticated active membership. Foreign child identifiers are concealed as 404; missing sessions are 401. Aggregate queries run server-side, scan/issue datasets are paginated and capped, and sort/filter fields are schema allowlists.

Scanner evidence, Site names, URLs, axe text, routes, and reviewer notes remain untrusted strings. The web UI renders evidence and notes only through React text nodes/code blocks and never `dangerouslySetInnerHTML`; external help links are limited to HTTP(S). Manual updates accept only controlled states and at most 2,000 plain-text characters. Clients cannot assign tenant, Site, reviewer, timestamps, or automated lifecycle states.

### M7 artifact storage and privacy

Evidence buckets are private: anonymous access and `public-read` ACLs are forbidden. Production should disable ACLs/object ownership ambiguity, enable encryption at rest and version/lifecycle governance, use a dedicated least-privilege worker/API identity, and retain independent access logs that do not include signed URLs. MinIO development initialization explicitly removes anonymous access.

Only trusted worker code may create screenshot objects. Artifact type, PNG signature, MIME type, count, byte size, organization quota, retention, and opaque UUID key are server controlled. Browsers cannot upload objects or select bucket keys. PostgreSQL tenant relationships are the authority; cleanup and erasure delete only keys loaded from those scoped rows and never user-provided prefixes.

Artifact access requires authentication, active membership, and a tenant-scoped available/unexpired metadata lookup. The API returns an object-specific GET URL valid for at most five minutes. Raw object keys are omitted, URLs are never persisted or audited, deleted/expired objects cannot be signed, and foreign IDs use concealed 404 responses. Owner/admin is required for explicit deletion; organization erasure is owner-only with exact confirmation and active-scan exclusion.

Screenshots are privacy-sensitive even though scans cover public pages: visible public personal data can be captured. Collection is minimized to one fixed viewport PNG per successful page with 30-day default retention and remains optional to the accessibility result. These controls do not by themselves establish GDPR, CCPA, HIPAA, or other regulatory compliance.

The centralized case-insensitive URL redactor replaces values for `token`, `access_token`, `auth`, `authorization`, `password`, `passwd`, `secret`, `api_key`, `apikey`, `key`, `session`, `sessionid`, `code`, `jwt`, `signature`, and `sig` in display/log contexts. Crawl identity retains meaningful parameters separately. Logs and audit metadata must never contain signed URLs, object credentials, screenshot bytes, or sensitive query values.

### M8 billing and webhook safety

Billing scope comes only from the authenticated active Organization and revalidated membership. Owners/admins may start Checkout or open the Customer Portal; members may view the bounded billing summary. The API never accepts an Organization ID, Stripe Customer ID, arbitrary Price ID, Checkout return URL, or entitlement object from the browser. Configured return URLs prevent open redirects.

Stripe webhooks are the one public billing mutation route. They bypass cookie authentication and browser Origin checks only through explicit route metadata, then require Stripe verification against the exact raw bytes and configured webhook secret. Missing/tampered signatures fail before JSON is trusted. Full events, signatures, secret keys, Checkout URLs, card details, and payment methods are never logged or audited.

`StripeEvent.stripeEventId` is durable replay protection. Receipt insertion, subscription mutation, and verified-state audit events share one database transaction, so retries after a failed transaction remain processable and duplicate delivery has no duplicate effect. Per-subscription event time prevents older or same-time ambiguous events from replacing newer state. Customer/Organization mismatches fail closed and do not mutate either tenant.

Only mapped Price IDs with `active` or `trialing` state grant paid entitlements. Checkout success and invoice events cannot forge a plan. Payment failure reduces new usage to Free limits without deleting data. Site, Scan, and artifact quota decisions are tenant-scoped and server-counted; advisory locks prevent ordinary concurrent bypass, and scan idempotency is checked before usage is counted.

## Supply chain and operations

Pin lockfile dependencies, run lint/typecheck/tests in CI, scan dependencies and container images, use non-root minimal runtime images, and patch Chromium promptly. Back up PostgreSQL and test restoration. Monitor SSRF denials, authorization failures, queue age, worker crashes, scan budgets, and unusual artifact volume.

### M9 production controls

Production startup rejects missing/short session-key material, disabled distributed limiting, local object credentials, missing Stripe/Price configuration, and non-HTTPS public/Checkout/Portal origins. Validation errors name variables but never echo values. `trust proxy` is disabled unless an exact hop count is configured; only Express's resulting client address is used for IP limits.

Credentialed CORS reflects only the configured web origin. Unsafe cookie-authenticated requests still require the same exact Origin. API responses are `no-store` and carry restrictive CSP, frame, MIME, referrer, and permissions headers plus production HSTS. The current Next.js hydration output requires narrowly documented `unsafe-inline` script/style directives; `unsafe-eval`, third-party script origins, embedding, plugins, and broad network destinations remain forbidden. Moving to per-response nonces is a P1 hardening item.

Redis fixed windows protect signup/login, ownership checks, Scan creation, billing sessions/webhooks, artifact signing, and erasure. Actor/tenant scope is selected only after server authentication and membership; public endpoints use the trusted-proxy-derived address. Redis keys contain an HMAC digest, not raw IP/email/token. Protected operations fail closed with a structured 503 when Redis is unavailable and return structured 429 responses when limited.

Application SSRF checks remain defense in depth. Production worker networks must independently deny private, local, link-local, metadata, reserved, and control-plane destinations. Chromium runs non-root with its Linux sandbox explicitly enabled, a root-owned SUID sandbox helper, a read-only root filesystem, and bounded temp/shm. The checked-in Docker Desktop production-like profile drops every capability and adds back `SYS_ADMIN`, `SYS_CHROOT`, `SETUID`, and `SETGID`, which that runtime's SUID sandbox needs for namespace creation and its subsequent identity/chroot isolation; it does not run the container as privileged. A real Linux deployment should instead use rootless/unprivileged user namespaces plus a Chromium-compatible seccomp profile and remove these capabilities after an actual launch probe passes. CPU, memory, and PID ceilings remain deployment-platform controls. Since browser and worker control traffic currently share a namespace, a filtered browser-egress proxy or separate namespace is required before high-risk scale.

Production runtime image stages apply available Debian security updates and remove npm/corepack because package installation is a build/release concern, not an application-runtime capability. Release CI rescans the exact immutable images and blocks fixed critical/high findings; unfixed findings require an explicit reachability review and documented risk decision.

The 2026-08-28 local release scan used checksum-verified Trivy 0.72.0 and the CI-equivalent `CRITICAL,HIGH`, `ignore-unfixed`, exit-code-1 policy against the exact final API, web, worker, and migration image IDs. All returned zero fixable Critical/High findings. The informational pass found only Debian findings without vendor fixes (API 4 Critical/26 High, web 4/26, worker 7/47, migration 4/26; statuses `affected`, `fix_deferred`, or `will_not_fix`). They remain subject to continuous vendor monitoring and release-time rescanning. The non-root/read-only runtime, reduced capabilities, absence of package managers, Chromium sandbox, and worker egress isolation requirements reduce reachability but do not make unfixed vulnerabilities harmless.

CI performs frozen install, migrations/status, quality gates, dependency audit, full-history secret scanning, image builds, and Trivy high/critical gates. Repository scripts redact candidate secret values and report only locations/categories. A real finding requires immediate credential rotation and Git-history remediation, not only latest-file deletion.
