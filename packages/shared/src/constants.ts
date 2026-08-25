export const PRODUCT_NAME = 'AccessPulse';

export const PRODUCT_DISCLAIMER =
  'Automated testing catches only a subset of accessibility problems. AccessPulse is not a compliance certificate; a complete assessment requires knowledgeable human evaluation.';

export const API_ERROR_CODES = {
  invalidInput: 'INVALID_INPUT',
  unauthorized: 'UNAUTHORIZED',
  forbidden: 'FORBIDDEN',
  notFound: 'NOT_FOUND',
  conflict: 'CONFLICT',
  internal: 'INTERNAL_ERROR',
  invalidCredentials: 'INVALID_CREDENTIALS',
  sessionExpired: 'SESSION_EXPIRED',
  rateLimited: 'RATE_LIMITED',
} as const;

export const MEMBERSHIP_ROLES = ['owner', 'admin', 'member'] as const;

export type MembershipRole = (typeof MEMBERSHIP_ROLES)[number];

export const ORGANIZATION_ROLE_PERMISSIONS = {
  owner: ['organization:read', 'organization:update', 'organization:archive', 'membership:manage'],
  admin: ['organization:read', 'organization:update', 'membership:manage'],
  member: ['organization:read'],
} as const satisfies Record<MembershipRole, readonly string[]>;

export const SCAN_QUEUE_NAME = 'accessibility-scans';

export const SCAN_CONTRACT_VERSION = 2 as const;
export const SCAN_BUDGET_VERSION = 1 as const;
export const SCANNER_VERSION = 2 as const;
export const CRAWL_SCOPE_VERSION = 1 as const;
export const MAX_DISCOVERED_LINKS_PER_PAGE = 100;
export const MAX_CRAWL_QUEUE_MULTIPLIER = 10;

export const MVP_SCAN_LIMITS = {
  maximumPages: 25,
  maximumCrawlDepth: 2,
  maximumRedirects: 3,
  maximumTotalRuntimeMs: 120_000,
  perPageTimeoutMs: 15_000,
  maximumResponseBytes: 2 * 1_024 * 1_024,
  maximumRequestsPerPage: 50,
  crawlerConcurrency: 2,
  maximumActiveScansPerSite: 1,
  maximumActiveScansPerOrganization: 5,
} as const;

export const SCAN_QUEUE_POLICY = {
  attempts: 3,
  backoffDelayMs: 1_000,
  completedRetentionSeconds: 24 * 60 * 60,
  failedRetentionSeconds: 7 * 24 * 60 * 60,
  workerLockDurationMs: 60_000,
  workerMaxStalledCount: 1,
} as const;

export const SCAN_AUDIT_ACTIONS = {
  requested: 'scan.requested',
  queued: 'scan.queued',
  started: 'scan.started',
  completed: 'scan.completed',
  failed: 'scan.failed',
  cancelled: 'scan.cancelled',
} as const;

export const ISSUE_AUDIT_ACTIONS = {
  ignored: 'issue.ignored',
  unignored: 'issue.unignored',
} as const;

export const MANUAL_CHECK_AUDIT_ACTIONS = {
  updated: 'manual_check.updated',
} as const;

export const ARTIFACT_AUDIT_ACTIONS = {
  deleted: 'artifact.deleted',
} as const;

export const ORGANIZATION_ERASURE_AUDIT_ACTIONS = {
  requested: 'organization.erasure_requested',
  completed: 'organization.erasure_completed',
} as const;

export const BILLING_AUDIT_ACTIONS = {
  checkoutStarted: 'billing.checkout_started',
  portalOpened: 'billing.portal_opened',
  subscriptionActivated: 'billing.subscription_activated',
  subscriptionChanged: 'billing.subscription_changed',
  subscriptionCancelled: 'billing.subscription_cancelled',
} as const;

export const SITE_AUDIT_ACTIONS = {
  created: 'site.created',
  updated: 'site.updated',
  archived: 'site.archived',
  verificationRequested: 'site.verification.requested',
  verificationSucceeded: 'site.verification.succeeded',
  verificationFailed: 'site.verification.failed',
} as const;

export const SITE_VERIFICATION_META_NAME = 'accesspulse-site-verification';
