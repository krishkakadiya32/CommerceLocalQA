# AccessPulse data model

## Account-security additions

`User` includes nullable `emailVerifiedAt`, normalized unique `phoneNumber`, nullable `phoneVerifiedAt`, nullable `passwordChangedAt`, and `emailVerificationRequired`. Existing pre-migration users receive `emailVerificationRequired=false`; new users default to `true` and cannot enter product/tenant APIs before email verification.

`AuthChallenge` belongs to one User and records a controlled purpose, HMAC digest, optional normalized target, UTC expiry/consumption/invalidation timestamps, and bounded attempts. Raw secrets are never fields. `AuditLog.organizationId` is nullable so pre-organization account-security events can be recorded without inventing tenant ownership; tenant audit reads remain organization-scoped.

## Tenancy rule

Every tenant-owned row belongs to an `Organization` directly or through a mandatory parent. Globally identified records are still queried through organization scope. All timestamps are UTC.

## Core entities

- `User`: identity profile with unique email and timestamps; no tenant data lives directly on it.
- `Session`: user-owned authentication session containing only a token digest, expiry/revocation times, and a revalidated active-organization preference.
- `Organization`: tenant boundary, name, slug, and timestamps.
- `Membership`: joins user and organization with `owner`, `admin`, `member`, or `viewer` role; unique per pair.
- `Site`: organization-owned canonical public origin, display name, scan defaults, verification/trust timestamps, status, and nullable archival time.
- `SiteVerification`: organization/site-owned proof attempt containing the method, token digest, state, expiry, verified time, safe failure code, and timestamps. Raw meta-tag tokens are never persisted.
- `Scan`: organization/site-owned orchestration execution with tenant-scoped idempotency key, trigger/status, immutable trusted budget snapshot, queue/state timestamps, structured error code, counters, attempt count, and recoverable worker lease.
- `ScannedPage`: scan-owned normalized route, final URL, HTTP status, timing, and bounded metadata.
- `AccessibilityIssue`: durable site-owned identity and lifecycle state (`open`, `fixed`, `regressed`, `ignored`, `needs_manual_review`) with first/last seen scans.
- `IssueOccurrence`: evidence that an issue appeared on a scanned page in a scan; includes bounded impact, locator, summary, evidence hash, and optional artifact key.
- `ManualCheck`: organization/site-owned, versioned human-checklist result with category, controlled status, guidance, optional reviewer, bounded plain-text notes, and review time.
- `EvidenceArtifact`: immutable organization/Site/Scan/page-owned private-object metadata with opaque key, fixed type/MIME, byte size, SHA-256 checksum, availability state, retention deadline, and deletion timestamps.
- `Subscription`: one-per-organization Stripe customer/subscription references, mapped Price/plan, controlled billing status, periods, cancellation/trial state, last-applied event ordering, and entitlement snapshot.
- `StripeEvent`: durable unique Stripe event receipt containing type/time/payload hash and an optional Organization relationship; no full payment payload is retained.
- `AuditLog`: organization-owned actor/action/target record with safe structured metadata and timestamp.

## Relationships

```text
User ──< Session
  └──< Membership >── Organization
                              ├──< Site ──< SiteVerification
                              │      ├──< Scan ──< ScannedPage ──< IssueOccurrence
                              │      │                    └──< EvidenceArtifact
                              │      ├──< AccessibilityIssue ────────^
                              │      └──< ManualCheck
                              ├──── Subscription
                              ├──< StripeEvent
                              └──< AuditLog
```

`Scan` carries `organizationId` in addition to `siteId` to support explicit database constraints and efficient tenant filters. Evidence relations must guarantee that occurrence, issue, page, scan, and site resolve to the same tenant/site.

## Stable issue fingerprint

Fingerprint input is versioned and canonicalized:

```text
sha256(version | siteId | normalizedRoute | axeRuleId | stableTarget)
```

`normalizedRoute` uses a normalized path and an explicit, conservative query policy. `stableTarget` prefers durable semantics: element ID when non-generated, stable test/data attributes from an allowlist, accessible role/name context, landmark ancestry, tag, and a sanitized evidence hash. Volatile classes, framework IDs, text containing personal data, and `nth-child` alone are excluded. A positional hint may aid display but cannot be the sole identity.

Fingerprint version is stored so future algorithms can coexist and be migrated deliberately. A unique constraint on `(siteId, fingerprintVersion, fingerprint)` prevents duplicate durable issues.

## Lifecycle transitions

- First detection creates `open`, or `needs_manual_review` for rules requiring judgment.
- Detection updates `lastSeenScanId`; an ignored issue stays ignored unless explicitly restored.
- After a successful comparable scan covers the route and does not reproduce it, an open/regressed issue becomes `fixed`.
- A later occurrence of a fixed issue makes it `regressed`.
- Failed, partial, or budget-exhausted scans do not mark absent issues fixed.

Lifecycle transitions and manual overrides are audited. Comparison requires matching scan scope/configuration sufficiently to avoid false fixes.

## Index and deletion expectations

Index tenant IDs on all organization-owned tables, scan status/time, page route, issue state/last seen, and audit time. Use composite uniqueness for membership, normalized site origin within an organization, page per scan/route, occurrence per scan/page/issue, and external Stripe IDs where applicable. Organization deletion is an explicit asynchronous workflow that removes database rows and artifacts; it is never an accidental cascade from user deletion.

M1 treats `DELETE /organizations/:id` as archival (`archivedAt`) rather than physical deletion. This immediately removes the organization from normal access while preserving relational and audit integrity for the later erasure workflow.

M2 similarly treats `DELETE /v1/sites/:siteId` as archival. The `(organizationId, normalizedOrigin)` constraint prevents duplicate origins within a tenant, while composite Site relationships prevent child rows from crossing organization boundaries. Site queries index organization/status and organization/archive/creation time; verification queries index tenant/site/status and creation time.

Pending HTML meta-tag challenges expire after 24 hours. Successful verification changes the attempt to `verified`, sets `verifiedAt`, and extends `expiresAt` to the 180-day ownership-trust horizon. Site reads lazily reconcile expired pending/verified attempts and remove active trust until a new proof succeeds.

M3 adds unique `(organizationId, siteId, idempotencyKey)` Scan identity, organization/Site creation-time indexes, and a status/lease-expiry index. Historical Scan rows are backfilled with their immutable ID as a collision-free key. `enqueuedAt` distinguishes a database request from confirmed queue publication. `leaseToken` and `leaseExpiresAt` make worker claim/recovery conditional; terminal updates require the current token. `errorCode` is an allowlisted category, never an upstream message or stack trace.

The supported M3 state machine is:

```text
queued ──claim──> running ──success──> completed
                      └────failure──> failed
```

An expired running lease may be reclaimed as running. Duplicate delivery of a non-expired running or terminal Scan is a no-op. `partial` and `cancelled` remain reserved enum values without public mutation endpoints until later milestones define their transitions.

M4 adds `ScannedPage.outcome`, title, request/byte/issue counters, timing, and a safe failure code. A completed Scan has exactly one M4 page; a scanner failure may retain one bounded failed-page record. `AccessibilityIssue` stores axe-supplied impact, help, description, URL, and raw tags. `IssueOccurrence` adds a sanitized opening-tag skeleton and bounded axe target. No full page HTML is stored.

M4 uses the version-1 fingerprint helper but deliberately does not implement fixed/regressed transitions. It upserts the current deterministic issue and advances `lastSeenScanId`; M5 defines scan comparability and absence-based lifecycle changes. Indexes support Scan-to-page, rule lookup, and Scan/page occurrence access.

M5 adds immutable scanner, fingerprint, and crawl-scope versions to `Scan`; coverage counters, `coverageComplete`, `budgetExhausted`, and safe `partialReason`; and crawl depth, discovery parent, and unique crawl key to `ScannedPage`. `AccessibilityIssue` records explicit first/last-seen, fixed, regressed, and ignored timestamps plus the lifecycle state to restore after ignore. Indexes support tenant/Site coverage history and lifecycle queries.

The M5 terminal success states are `completed` for complete coverage and `partial` for useful but incomplete results. A partial scan retains page findings but cannot supply absence evidence. Occurrence uniqueness remains `(scanId, scannedPageId, issueId)`. Finalization checks the active lease and performs pages, occurrences, lifecycle reconciliation, counters, and terminal state in one transaction, so duplicate delivery cannot repeat transitions.

M6 adds immutable per-scan `newIssues`, `fixedIssues`, and `regressedIssues` summary counters. Manual checks carry `checklistVersion` and `category`; `(siteId, checklistVersion, key)` remains unique, making repeated initialization idempotent and future checklist revisions explicit. Reviewer identity uses the existing assignee relation, and non-reviewed state clears reviewer, review timestamp, and note.

M7 adds `EvidenceArtifact` with direct composite-safe tenant relationships to Organization, Site, Scan, and ScannedPage. `(scannedPageId, artifactType)` limits a page to one screenshot, while unique opaque `objectKey` prevents aliasing. `status` moves through `pending`, `available`, `delete_failed`, and `deleted`; only available, unexpired rows may be signed. Retention indexes support bounded cleanup claims, and organization/scan indexes support quota and detail queries.

Organizations gain `erasureRequestedAt` and `erasedAt`. Successful erasure deletes Sites and their tenant children, subscriptions, memberships, and storage objects, nulls active session pointers, and retains a renamed inaccessible Organization plus minimal requested/completed AuditLog tombstones. This is an application workflow, not a representation of regulatory compliance.

M8 makes `Subscription.organizationId`, Stripe customer ID, and Stripe subscription ID unique. It adds Price ID, UTC period start/end, cancel-at-period-end, trial end, and last-applied Stripe event time/ID. `StripeEvent` has a globally unique Stripe event ID and SHA-256 payload integrity value; event processing stores no full Stripe body. Organization erasure removes the Subscription, while minimal event receipts may retain a null Organization reference to continue replay defense without exposing tenant content or payment details.

Scan usage uses accepted `Scan.createdAt` rows in the current UTC calendar month. Idempotent retries reuse the existing row and therefore do not consume again. Site allowance counts only non-archived Sites. No downgrade or payment state performs destructive data migration.
