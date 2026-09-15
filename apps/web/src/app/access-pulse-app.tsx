'use client';

import { PRODUCT_DISCLAIMER } from '@accesspulse/shared';
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useHashRoute, type AppRoute } from './use-hash-route';
import { issueGuidance } from './issue-guidance';
import { WorkspaceOverview } from './workspace-overview';
import { TeamPanel } from './team-panel';
import { SupportForm } from './support-form';
import { ClientReportPanel } from './client-report-panel';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

interface WorkspacePageCopy {
  eyebrow: string;
  title: string;
  description: string;
  action?: string | undefined;
}

function workspacePageCopy(
  route: AppRoute,
  organizationName: string,
  hasWebsites: boolean,
  hasSelectedSite: boolean,
): WorkspacePageCopy {
  switch (route) {
    case 'overview':
      return {
        eyebrow: 'Home',
        title: organizationName,
        description: 'See what needs attention and take the next useful action.',
        action: hasWebsites ? 'View websites' : 'Add your first website',
      };
    case 'sites':
      return {
        eyebrow: 'Portfolio',
        title: 'Websites',
        description: 'Add, verify, and open the websites your team monitors.',
      };
    case 'scans':
      return {
        eyebrow: 'Website monitoring',
        title: 'Scans',
        description: 'Run a bounded scan and understand exactly what it covered.',
        action: hasSelectedSite ? 'All websites' : undefined,
      };
    case 'issues':
      return {
        eyebrow: 'Remediation',
        title: 'Issues',
        description: 'Prioritize the barriers that matter most, fix them, and confirm the result.',
        action: hasSelectedSite ? 'All websites' : undefined,
      };
    case 'manual-review':
      return {
        eyebrow: 'Human testing',
        title: 'Human Review',
        description: 'Complete the checks that automated tools cannot decide reliably.',
        action: hasSelectedSite ? 'All websites' : undefined,
      };
    case 'evidence':
      return {
        eyebrow: 'Private evidence',
        title: 'Evidence',
        description: 'Review retained screenshots from the latest website scan.',
        action: hasSelectedSite ? 'All websites' : undefined,
      };
    case 'billing':
      return {
        eyebrow: 'Plan & usage',
        title: 'Billing',
        description: 'Understand your current limits and verified subscription state.',
      };
    case 'organization':
      return {
        eyebrow: 'Workspace settings',
        title: 'Team & organization',
        description: 'Manage access and keep each customer workspace safely separated.',
      };
    case 'site-overview':
      return {
        eyebrow: 'Website',
        title: 'Website overview',
        description: 'See ownership, monitoring status, and the next step for this website.',
        action: hasSelectedSite ? 'All websites' : undefined,
      };
    case 'site-settings':
      return {
        eyebrow: 'Website',
        title: 'Website settings',
        description: 'Manage this website’s name, verification, and monitoring lifecycle.',
        action: hasSelectedSite ? 'All websites' : undefined,
      };
    default:
      return {
        eyebrow: 'AccessPulse',
        title: 'Workspace',
        description: 'Monitor accessibility work with clear evidence and human review.',
      };
  }
}

function humanizeCategory(value: string): string {
  const words = value.replaceAll('-', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function formatUtcDateTime(value: string | number | Date | null | undefined): string {
  if (!value) return '—';
  const date = typeof value === 'object' && value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-US', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  });
}

function formatUtcDate(value: string | number | Date | null | undefined): string {
  if (!value) return '—';
  const date = typeof value === 'object' && value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-US', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

interface OrganizationSummary {
  role: 'owner' | 'admin' | 'member';
  organization: { id: string; name: string; slug: string };
}

interface SessionPayload {
  user: {
    id: string;
    email: string;
    displayName: string | null;
    emailVerifiedAt: string | null;
    emailVerificationRequired: boolean;
  };
  activeOrganizationId: string | null;
  organizations: OrganizationSummary[];
}

interface ProfilePayload {
  id: string;
  displayName: string | null;
  email: string;
  emailVerifiedAt: string | null;
  phoneNumber: string | null;
  phoneVerifiedAt: string | null;
  passwordChangedAt: string | null;
  createdAt: string;
}

interface AccountSessionPayload {
  id: string;
  current: boolean;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
}

interface DashboardPayload {
  organization: { id: string; name: string; slug: string };
  sites: { active: number; verified: number; unverified: number };
  scans: { active: number; recentFailures: number; recentPartial: number };
  issues: { open: number; regressed: number; fixed: number; ignored: number };
  sitesWithRegressions: number;
  recentScans: ScanPayload[];
}

interface BillingPayload {
  plan: 'free' | 'starter' | 'growth' | 'agency';
  planName: string;
  status:
    | 'free'
    | 'trialing'
    | 'active'
    | 'past_due'
    | 'unpaid'
    | 'cancelled'
    | 'incomplete'
    | 'incomplete_expired'
    | 'paused';
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  trialEnd: string | null;
  hasBillingCustomer: boolean;
  checkoutAvailable: boolean;
  entitlements: {
    maximumSites: number;
    maximumScansPerPeriod: number;
    maximumPages: number;
    artifactOrganizationQuotaBytes: number;
    artifactRetentionDays: number;
  };
  availablePlans: Array<{
    key: 'starter' | 'growth' | 'agency';
    name: string;
    entitlements: {
      maximumSites: number;
      maximumScansPerPeriod: number;
      maximumPages: number;
      artifactOrganizationQuotaBytes: number;
      artifactRetentionDays: number;
    };
  }>;
  usage: {
    sites: number;
    scansThisPeriod: number;
    retainedArtifactBytes: number;
    retainedArtifactCount: number;
  };
}

interface ProblemDetails {
  detail?: string;
  code?: string;
  correlationId?: string;
}

class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly correlationId?: string,
  ) {
    super(message);
  }
}

const SCAN_STATUS_COPY: Record<ScanPayload['status'], string> = {
  queued: 'Waiting to start',
  running: 'Scanning your website',
  completed: 'Completed',
  partial: 'Partial coverage',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

function scanProgressCopy(scan: ScanPayload): string {
  if (scan.status === 'queued') return 'Your scan is next in line and will start shortly.';
  if (scan.status === 'running') {
    return `${scan.pagesCompleted} of ${Math.max(scan.pagesDiscovered, scan.pagesAttempted ?? 0, 1)} pages checked`;
  }
  if (scan.status === 'partial')
    return 'The scan finished with partial coverage. Review the reason before relying on absence of findings.';
  if (scan.status === 'failed')
    return 'The scan could not finish safely. You can retry after addressing the reported cause.';
  if (scan.status === 'cancelled') return 'This scan was cancelled before completion.';
  return `${scan.pagesCompleted} page${scan.pagesCompleted === 1 ? '' : 's'} checked`;
}

const SCAN_FAILURE_COPY: Record<string, string> = {
  TOTAL_RUNTIME_EXCEEDED: 'The scan reached its total runtime limit.',
  SCAN_RUNTIME_EXCEEDED: 'The scan reached its total runtime limit.',
  PAGE_LIMIT_EXCEEDED: 'The scan reached the page limit before every discovered page was checked.',
  DISCOVERY_LIMIT_EXCEEDED: 'The page discovery limit was reached.',
  PAGE_FAILURE: 'One or more pages could not be checked.',
  PAGE_NAVIGATION_TIMEOUT: 'A page took too long to respond.',
  PAGE_REQUEST_LIMIT_EXCEEDED: 'A page exceeded the safe request limit.',
  PAGE_RESPONSE_BYTES_EXCEEDED: 'A page exceeded the safe transfer limit.',
  PAGE_REDIRECT_LIMIT_EXCEEDED: 'A page exceeded the safe redirect limit.',
  UNSAFE_BROWSER_NAVIGATION: 'A navigation was blocked by the network safety policy.',
  INVALID_PAGE_CONTENT_TYPE: 'The destination did not return a supported web page.',
  BROWSER_FAILURE: 'The browser could not complete this scan.',
  AXE_EXECUTION_FAILED: 'Automated accessibility analysis could not complete on a page.',
  NETWORK_DNS_LOOKUP_FAILED: 'The public website address could not be resolved.',
  NETWORK_PRIVATE_IP_BLOCKED: 'The address resolved to a private or restricted network.',
  NETWORK_HOST_PROHIBITED: 'The destination host is prohibited by the network safety policy.',
  NETWORK_INVALID_HOST: 'The website address could not be validated safely.',
  NETWORK_UNSUPPORTED_PROTOCOL: 'Only HTTP and HTTPS protocols are supported.',
  SITE_ARCHIVED: 'The website was archived while a scan was pending.',
  JOB_CONTRACT_MISMATCH: 'The scan configuration changed before processing began.',
  WORKER_INTERNAL_ERROR: 'The worker encountered an unexpected internal error.',
};

function scanFailureCopy(code: string | null): string | null {
  if (!code) return null;
  return (
    SCAN_FAILURE_COPY[code] ??
    'The scan could not complete safely. Try again or contact support with the scan time.'
  );
}

interface VerificationSummary {
  id: string;
  status: 'pending' | 'verified' | 'failed' | 'expired';
  expiresAt: string;
  verifiedAt: string | null;
  failureCode: string | null;
}

interface SitePayload {
  id: string;
  name: string;
  origin: string;
  normalizedOrigin: string;
  status: 'pending_verification' | 'active' | 'paused' | 'archived';
  verifiedAt: string | null;
  verificationExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  verifications: VerificationSummary[];
  monitoring?: {
    latestScan: Pick<
      ScanPayload,
      | 'id'
      | 'status'
      | 'createdAt'
      | 'newIssues'
      | 'fixedIssues'
      | 'regressedIssues'
      | 'pagesCompleted'
    > | null;
    openIssues: number;
    regressedIssues: number;
  };
}

interface VerificationChallenge extends VerificationSummary {
  token: string;
  metaTag: string;
}

interface ScanPayload {
  id: string;
  siteId: string;
  status: 'queued' | 'running' | 'completed' | 'partial' | 'failed' | 'cancelled';
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  errorCode: string | null;
  coverageComplete: boolean;
  pagesDiscovered: number;
  pagesAttempted: number;
  pagesCompleted: number;
  pagesFailed: number;
  budgetExhausted: boolean;
  partialReason: string | null;
  newIssues: number;
  fixedIssues: number;
  regressedIssues: number;
  pages: Array<{
    id: string;
    finalUrl: string;
    normalizedRoute: string;
    title: string | null;
    outcome: 'completed' | 'failed';
    issueCount: number;
    failureCode: string | null;
    completedAt: string | null;
    artifacts?: EvidenceArtifactPayload[];
    occurrences?: Array<{
      id: string;
      impact: string;
      summary: string;
      issue: { id: string; axeRuleId: string; title: string; helpUrl: string };
    }>;
  }>;
  _count: { pages: number; occurrences: number };
}

interface IssuePayload {
  id: string;
  axeRuleId: string;
  impact: string;
  title: string;
  normalizedRoute: string;
  status: 'open' | 'fixed' | 'regressed' | 'ignored' | 'needs_manual_review';
  firstSeenAt: string;
  lastSeenAt: string;
  description?: string;
  helpUrl?: string;
  axeTags?: string[];
  fixedAt?: string | null;
  regressedAt?: string | null;
  ignoredAt?: string | null;
  ignoredReason?: string | null;
  _count?: { occurrences: number };
  occurrences?: Array<{
    id: string;
    scanId: string;
    impact: string;
    stableLocator: string;
    summary: string;
    htmlSnippet: string;
    createdAt: string;
    scannedPage: {
      finalUrl: string;
      normalizedRoute: string;
      artifacts?: EvidenceArtifactPayload[];
    };
  }>;
}

interface EvidenceArtifactPayload {
  id: string;
  artifactType: 'screenshot';
  contentType: 'image/png';
  byteSize: number;
  createdAt: string;
  retentionUntil: string;
}

interface ScanListPayload {
  items: ScanPayload[];
  total: number;
  page: number;
  limit: number;
}

interface SiteDashboardPayload {
  site: SitePayload;
  latestScan: ScanPayload | null;
  issues: { open: number; regressed: number; fixed: number; ignored: number };
  manualReview: { total: number; reviewed: number; byStatus: Record<string, number> };
}

interface ManualCheckPayload {
  id: string;
  category: string;
  title: string;
  guidance: string;
  status: 'not_started' | 'pass' | 'fail' | 'not_applicable' | 'needs_review';
  notes: string | null;
  reviewedAt: string | null;
  assignee: { id: string; displayName: string | null } | null;
}

interface ManualCheckListPayload {
  checklistVersion: number;
  total: number;
  reviewed: number;
  checks: ManualCheckPayload[];
}

interface IssueListPayload {
  items: IssuePayload[];
  total: number;
  page: number;
  limit: number;
}

type IconName =
  | 'overview'
  | 'sites'
  | 'scans'
  | 'issues'
  | 'review'
  | 'evidence'
  | 'billing'
  | 'organization'
  | 'shield'
  | 'mail'
  | 'check'
  | 'warning';

type ConfirmationIntent =
  | { kind: 'archive-site'; title: string; description: string }
  | { kind: 'erase-organization'; title: string; description: string }
  | { kind: 'ignore-issue'; title: string; description: string; issue: IssuePayload }
  | { kind: 'revoke-sessions'; title: string; description: string };

function AppIcon({ name }: { name: IconName }) {
  const paths: Record<IconName, ReactNode> = {
    overview: <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />,
    sites: <path d="M4 5.5h16v13H4zM8 2.5v3M16 2.5v3M4 9.5h16" />,
    scans: <path d="M4 12a8 8 0 1 0 16 0M12 4v8l5 3" />,
    issues: <path d="M12 3 2.8 20h18.4L12 3Zm0 6v5m0 3.1v.1" />,
    review: <path d="M5 3h14v18H5zM8 8l2 2 5-5M8 15h8" />,
    evidence: <path d="M4 4h16v16H4zM7 15l3-3 2 2 3-4 2 3M8 8h.1" />,
    billing: <path d="M3 6h18v12H3zM3 10h18M7 15h4" />,
    organization: <path d="M4 20v-8h6v8m4 0V4h6v16M7 9V4h4" />,
    shield: <path d="M12 2 4 5v6c0 5 3.4 8.7 8 11 4.6-2.3 8-6 8-11V5l-8-3Zm-3 9 2 2 4-4" />,
    mail: <path d="M3 5h18v14H3zM3 7l9 7 9-7" />,
    check: <path d="m5 12 4 4L19 6" />,
    warning: <path d="M12 3 2.8 20h18.4L12 3Zm0 6v5m0 3.1v.1" />,
  };
  return (
    <svg className="app-icon" viewBox="0 0 24 24" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}

function StatusBadge({ value }: { value: string }) {
  const labels: Record<string, string> = {
    verified: 'Verified',
    not_verified: 'Not verified',
    pending: 'Pending',
  };
  const normalized = value.replaceAll('_', ' ');
  const label = labels[value] ?? `${normalized.charAt(0).toUpperCase()}${normalized.slice(1)}`;
  return <span className={`status status-${value}`}>{label}</span>;
}

function CommerceMonitoringScene() {
  return (
    <div className="commerce-scene" aria-hidden="true">
      <span className="scene-orbit scene-orbit-one" />
      <span className="scene-orbit scene-orbit-two" />
      <span className="scene-node scene-node-one" />
      <span className="scene-node scene-node-two" />
      <span className="scene-node scene-node-three" />

      <div className="floating-signal signal-automated">
        <AppIcon name="scans" />
        <span>
          <strong>Bounded scans</strong>
          <small>Public pages only</small>
        </span>
      </div>
      <div className="floating-signal signal-evidence">
        <AppIcon name="evidence" />
        <span>
          <strong>Evidence retained</strong>
          <small>Private and time-bound</small>
        </span>
      </div>

      <div className="monitor-preview">
        <div className="monitor-preview-bar">
          <span className="preview-brand">
            <span>AP</span> AccessPulse
          </span>
          <span className="preview-live">Monitoring ready</span>
        </div>
        <div className="monitor-preview-body">
          <aside className="preview-nav">
            <span className="active">
              <AppIcon name="overview" /> Overview
            </span>
            <span>
              <AppIcon name="sites" /> Websites
            </span>
            <span>
              <AppIcon name="issues" /> Issues
            </span>
            <span>
              <AppIcon name="review" /> Human review
            </span>
          </aside>
          <div className="preview-content">
            <div className="preview-heading">
              <span>
                <small>Accessibility intelligence</small>
                <strong>Continuous accessibility</strong>
              </span>
              <span className="preview-verified">Verified origin</span>
            </div>
            <div className="preview-status-grid">
              <div>
                <AppIcon name="sites" />
                <span>
                  <small>Website ownership</small>
                  <strong>Ownership verified</strong>
                </span>
              </div>
              <div>
                <AppIcon name="scans" />
                <span>
                  <small>Monitoring boundary</small>
                  <strong>Same-origin crawl</strong>
                </span>
              </div>
              <div>
                <AppIcon name="review" />
                <span>
                  <small>Assessment workflow</small>
                  <strong>Humans in the loop</strong>
                </span>
              </div>
            </div>
            <div className="preview-lower-grid">
              <div className="preview-chart-card">
                <span>
                  <strong>Issue lifecycle</strong>
                  <small>Track fixes and regressions</small>
                </span>
                <svg viewBox="0 0 280 90" role="presentation">
                  <defs>
                    <linearGradient id="hero-chart-fill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#19704f" stopOpacity="0.45" />
                      <stop offset="100%" stopColor="#19704f" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <path className="chart-grid" d="M0 70H280M0 45H280M0 20H280" />
                  <path
                    className="chart-area"
                    d="M0 68C35 66 43 28 76 36s46 34 78 12 48-28 78-4 31 12 48-2V90H0Z"
                  />
                  <path
                    className="chart-line"
                    d="M0 68C35 66 43 28 76 36s46 34 78 12 48-28 78-4 31 12 48-2"
                  />
                </svg>
              </div>
              <div className="preview-activity-card">
                <strong>Monitoring workflow</strong>
                <span>
                  <i className="activity-dot activity-dot-success" /> Findings normalized
                </span>
                <span>
                  <i className="activity-dot activity-dot-info" /> Evidence linked
                </span>
                <span>
                  <i className="activity-dot activity-dot-warning" /> Human review required
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="shield-object">
        <AppIcon name="check" />
      </div>
    </div>
  );
}

function ConfirmationDialog({
  intent,
  busy,
  onCancel,
  onConfirm,
}: {
  intent: ConfirmationIntent | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (confirmation?: string) => void;
}) {
  const [confirmation, setConfirmation] = useState('');
  const dialogRef = useRef<HTMLElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!intent) return;
    returnFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = window.requestAnimationFrame(() => {
      dialogRef.current
        ?.querySelector<HTMLElement>('input, button:not(:disabled), select, textarea, a[href]')
        ?.focus();
    });
    return () => {
      window.cancelAnimationFrame(frame);
      returnFocusRef.current?.focus();
    };
  }, [intent]);

  if (!intent) return null;
  const typed = intent.kind === 'erase-organization';
  function handleDialogKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape' && !busy) {
      event.preventDefault();
      onCancel();
      return;
    }
    if (event.key !== 'Tab') return;
    const controls = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]',
      ),
    );
    if (!controls.length) return;
    const first = controls[0];
    const last = controls.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }
  return (
    <div className="modal-backdrop" role="presentation">
      <section
        ref={dialogRef}
        className="confirmation-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirmation-title"
        aria-describedby="confirmation-description"
        onKeyDown={handleDialogKeyDown}
      >
        <div className="dialog-icon" aria-hidden="true">
          <AppIcon name="warning" />
        </div>
        <p className="eyebrow">Confirm action</p>
        <h2 id="confirmation-title">{intent.title}</h2>
        <p id="confirmation-description">{intent.description}</p>
        {typed ? (
          <label>
            Type <strong>ERASE ORGANIZATION</strong> to confirm
            <input
              autoFocus
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              autoComplete="off"
            />
          </label>
        ) : null}
        <div className="dialog-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={onCancel}
            disabled={busy}
            autoFocus={!typed}
          >
            Cancel
          </button>
          <button
            type="button"
            className="danger-button"
            disabled={busy || (typed && confirmation !== 'ERASE ORGANIZATION')}
            onClick={() => onConfirm(typed ? confirmation : undefined)}
          >
            {busy ? 'Working…' : typed ? 'Erase organization data' : 'Confirm'}
          </button>
        </div>
      </section>
    </div>
  );
}

function formText(form: FormData, field: string): string {
  const value = form.get(field);
  return typeof value === 'string' ? value : '';
}

function safeHttpUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body) headers.set('Content-Type', 'application/json');
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...init,
      cache: init?.cache ?? 'no-store',
      credentials: 'include',
      headers,
    });
  } catch {
    throw new Error('AccessPulse is temporarily unavailable. Check your connection and try again.');
  }
  if (!response.ok) {
    const problem = (await response.json().catch(() => ({}))) as ProblemDetails;
    throw new ApiRequestError(
      problem.detail ?? 'The request could not be completed.',
      response.status,
      problem.code,
      problem.correlationId ?? response.headers.get('X-Correlation-Id') ?? undefined,
    );
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export function AccessPulseApp() {
  const { route, navigate } = useHashRoute();
  const [session, setSession] = useState<SessionPayload | null>(null);
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [billing, setBilling] = useState<BillingPayload | null>(null);
  const [sites, setSites] = useState<SitePayload[]>([]);
  const [selectedSite, setSelectedSite] = useState<SitePayload | null>(null);
  const selectedSiteIdRef = useRef<string | null>(null);
  const siteGenerationRef = useRef(0);
  const workspaceRequestRef = useRef(0);
  const workspaceTransitionRef = useRef(false);
  const activeWorkspaceRef = useRef<string | null>(null);
  const issueRequestRef = useRef(0);
  const summaryRequestRef = useRef(0);
  const scanRequestRef = useRef(0);
  const issueDetailRequestRef = useRef(0);
  const [challenge, setChallenge] = useState<VerificationChallenge | null>(null);
  const [verificationMessage, setVerificationMessage] = useState<string | null>(null);
  const [scans, setScans] = useState<ScanPayload[]>([]);
  const [scanTotal, setScanTotal] = useState(0);
  const [scanPage, setScanPage] = useState(1);
  const [latestScanDetail, setLatestScanDetail] = useState<ScanPayload | null>(null);
  const latestScanDetailRef = useRef<ScanPayload | null>(null);
  const viewedScanIdRef = useRef<string | null>(null);
  const scanRequestsInFlight = useRef(new Set<string>());
  const [issues, setIssues] = useState<IssuePayload[]>([]);
  const [issueTotal, setIssueTotal] = useState(0);
  const [issuesLoading, setIssuesLoading] = useState(false);
  const [issuesError, setIssuesError] = useState<string | null>(null);
  const [scansError, setScansError] = useState<string | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [issuePage, setIssuePage] = useState(1);
  const [selectedIssue, setSelectedIssue] = useState<IssuePayload | null>(null);
  const [siteDashboard, setSiteDashboard] = useState<SiteDashboardPayload | null>(null);
  const [manualChecks, setManualChecks] = useState<ManualCheckListPayload | null>(null);
  const [issueStatusFilter, setIssueStatusFilter] = useState('');
  const [issueImpactFilter, setIssueImpactFilter] = useState('');
  const [issueRuleFilter, setIssueRuleFilter] = useState('');
  const [issueRouteFilter, setIssueRouteFilter] = useState('');
  const [issueSearch, setIssueSearch] = useState('');
  const [issueSort, setIssueSort] = useState('impact');
  const [issueDirection, setIssueDirection] = useState('desc');
  const [scanRequesting, setScanRequesting] = useState(false);
  const scanIdempotencyKey = useRef<string | null>(null);
  const [organizationName, setOrganizationName] = useState('');
  const [organizationCreating, setOrganizationCreating] = useState(false);
  const organizationCreatingRef = useRef(false);
  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot' | 'reset'>('signin');
  const [accountView, setAccountView] = useState<'workspace' | 'profile' | 'security' | 'billing'>(
    'workspace',
  );
  useEffect(() => {
    if (route === 'profile' || route === 'security') setAccountView(route);
    else if (accountView !== 'workspace') setAccountView('workspace');
  }, [accountView, route]);
  const [profile, setProfile] = useState<ProfilePayload | null>(null);
  const [accountSessions, setAccountSessions] = useState<AccountSessionPayload[]>([]);
  const [accountMessage, setAccountMessage] = useState<string | null>(null);
  const [verificationLink, setVerificationLink] = useState<{
    challengeId: string;
    token: string;
  } | null>(null);
  const [resetLink, setResetLink] = useState<{ challengeId: string; token: string } | null>(null);
  const [confirmationIntent, setConfirmationIntent] = useState<ConfirmationIntent | null>(null);
  const [confirmationBusy, setConfirmationBusy] = useState(false);
  const [copyConfirmed, setCopyConfirmed] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const authSubmittingRef = useRef(false);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const pendingActionsRef = useRef(new Set<string>());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const activeRole = session?.organizations.find(
    ({ organization }) => organization.id === session.activeOrganizationId,
  )?.role;
  const canManageWorkspace = activeRole === 'owner' || activeRole === 'admin';
  const manualCheckGroups = manualChecks
    ? Object.entries(
        manualChecks.checks.reduce<Record<string, ManualCheckPayload[]>>((groups, check) => {
          (groups[check.category] ??= []).push(check);
          return groups;
        }, {}),
      )
    : [];
  const evidencePages =
    latestScanDetail?.pages?.filter((page) => (page.artifacts?.length ?? 0) > 0) ?? [];
  const activeScan =
    (dashboard?.scans.active ?? 0) > 0 ||
    scans.some((scan) => scan.status === 'queued' || scan.status === 'running');

  function beginAction(action: string): boolean {
    if (pendingActionsRef.current.has(action)) return false;
    pendingActionsRef.current.add(action);
    setPendingAction(action);
    return true;
  }

  function finishAction(action: string): void {
    pendingActionsRef.current.delete(action);
    setPendingAction((current) => (current === action ? null : current));
  }

  const clearSiteData = useCallback(() => {
    siteGenerationRef.current += 1;
    issueDetailRequestRef.current += 1;
    setScanPage(1);
    setIssuePage(1);
    setSelectedIssue(null);
    setChallenge(null);
    setVerificationMessage(null);
    setCopyConfirmed(false);
    setScans([]);
    setScanTotal(0);
    setIssues([]);
    setIssueTotal(0);
    setIssuesLoading(false);
    setIssuesError(null);
    setScansError(null);
    setSummaryError(null);
    setSiteDashboard(null);
    setManualChecks(null);
    setLatestScanDetail(null);
    latestScanDetailRef.current = null;
    viewedScanIdRef.current = null;
    scanIdempotencyKey.current = null;
    setConfirmationIntent(null);
  }, []);

  function chooseSite(site: SitePayload): void {
    clearSiteData();
    selectedSiteIdRef.current = site.id;
    setSelectedSite(site);
    setIssueStatusFilter('');
    setIssueImpactFilter('');
    setIssueRuleFilter('');
    setIssueRouteFilter('');
    setIssueSearch('');
    try {
      window.sessionStorage?.setItem(`accesspulse:site:${session?.activeOrganizationId}`, site.id);
    } catch {
      /* Storage can be disabled; website selection still works. */
    }
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
    if (route === 'sites') navigate('site-overview');
  }

  function showWorkspaceSection(sectionId: 'organization' | 'billing'): void {
    setAccountView('workspace');
    navigate(sectionId);
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => {
        document
          .getElementById(sectionId)
          ?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      });
    }
  }

  const loadWorkspace = useCallback(
    async (payload: SessionPayload, requestId: number) => {
      if (workspaceRequestRef.current !== requestId) return;
      if (activeWorkspaceRef.current !== payload.activeOrganizationId) {
        activeWorkspaceRef.current = payload.activeOrganizationId;
        selectedSiteIdRef.current = null;
        setSelectedSite(null);
        clearSiteData();
      }
      setSession(payload);
      if (payload.user.emailVerificationRequired && !payload.user.emailVerifiedAt) {
        setDashboard(null);
        setBilling(null);
        setSites([]);
        setSelectedSite(null);
        setScans([]);
        setIssues([]);
        setSiteDashboard(null);
        setManualChecks(null);
        setLatestScanDetail(null);
        latestScanDetailRef.current = null;
        setSelectedIssue(null);
        return;
      }
      if (!payload.activeOrganizationId) {
        setDashboard(null);
        setBilling(null);
        setSites([]);
        setSelectedSite(null);
        setScans([]);
        setIssues([]);
        setSiteDashboard(null);
        setManualChecks(null);
        setLatestScanDetail(null);
        latestScanDetailRef.current = null;
        setSelectedIssue(null);
        return;
      }
      const [nextDashboard, sites, nextBilling] = await Promise.all([
        apiRequest<DashboardPayload>('/v1/dashboard'),
        apiRequest<SitePayload[]>('/v1/sites'),
        apiRequest<BillingPayload>('/v1/billing').catch(() => null),
      ]);
      if (workspaceRequestRef.current !== requestId) return;
      setDashboard(nextDashboard);
      setBilling(nextBilling);
      setSites(sites);
      let rememberedSite: string | null = null;
      try {
        rememberedSite =
          typeof window === 'undefined'
            ? null
            : (window.sessionStorage?.getItem(`accesspulse:site:${payload.activeOrganizationId}`) ??
              null);
      } catch {
        /* Storage is an optional convenience, never an authorization source. */
      }
      setSelectedSite(
        (current) =>
          sites.find(({ id }) => id === (current?.id ?? rememberedSite)) ??
          sites.find((s) => s.status === 'active') ??
          sites[0] ??
          null,
      );
    },
    [clearSiteData],
  );

  const refreshSession = useCallback(
    async (duringTransition = false) => {
      if (workspaceTransitionRef.current && !duringTransition) return;
      const requestId = ++workspaceRequestRef.current;
      const payload = await apiRequest<SessionPayload>('/v1/auth/session');
      await loadWorkspace(payload, requestId);
    },
    [loadWorkspace],
  );

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const parameters = new URLSearchParams(window.location.search);
      const challengeId = parameters.get('challenge');
      const token = parameters.get('token');
      const action = parameters.get('action');
      const checkout = parameters.get('checkout');
      if (challengeId && token && action === 'verify-email')
        setVerificationLink({ challengeId, token });
      if (challengeId && token && action === 'reset-password') {
        setResetLink({ challengeId, token });
        setMode('reset');
      }
      if (checkout === 'success') {
        setAccountMessage(
          'Checkout is complete. Your plan will update after AccessPulse receives verified billing confirmation.',
        );
      } else if (checkout === 'cancelled') {
        setAccountMessage('Checkout was cancelled. Your current plan and data are unchanged.');
      }
    }
    void refreshSession()
      .catch((caught) => {
        if (caught instanceof ApiRequestError && caught.status === 401) {
          setSession(null);
          return;
        }
        setError(
          caught instanceof Error
            ? caught.message
            : 'Your workspace could not be loaded. Please try again.',
        );
      })
      .finally(() => setLoading(false));
  }, [refreshSession]);

  const loadAccount = useCallback(async () => {
    const requestId = workspaceRequestRef.current;
    const [nextProfile, nextSessions] = await Promise.all([
      apiRequest<ProfilePayload>('/v1/profile'),
      apiRequest<AccountSessionPayload[]>('/v1/profile/sessions'),
    ]);
    if (workspaceTransitionRef.current || requestId !== workspaceRequestRef.current) return;
    setProfile(nextProfile);
    setAccountSessions(nextSessions);
  }, []);

  useEffect(() => {
    if (session && accountView !== 'workspace' && accountView !== 'billing') {
      void loadAccount().catch((caught) =>
        setError(
          caught instanceof Error ? caught.message : 'Account settings could not be loaded.',
        ),
      );
    }
  }, [accountView, loadAccount, session]);

  const refreshScans = useCallback(async (siteId: string, page = 1) => {
    const generation = siteGenerationRef.current;
    const key = `${generation}:${siteId}:${page}`;
    if (selectedSiteIdRef.current !== siteId || scanRequestsInFlight.current.has(key)) return;
    scanRequestsInFlight.current.add(key);
    const requestId = ++scanRequestRef.current;
    const current = () =>
      selectedSiteIdRef.current === siteId &&
      siteGenerationRef.current === generation &&
      scanRequestRef.current === requestId;
    try {
      const history = await apiRequest<ScanListPayload>(
        `/v1/sites/${siteId}/scans?page=${page}&limit=20`,
      );
      if (!current()) return;
      setScansError(null);
      setScans(history.items);
      setScanTotal(history.total);
      const targetScanId =
        viewedScanIdRef.current ??
        history.items.find((s) => ['completed', 'partial', 'failed'].includes(s.status))?.id ??
        null;
      if (!targetScanId) {
        latestScanDetailRef.current = null;
        setLatestScanDetail(null);
        return;
      }
      const currentDetail = latestScanDetailRef.current;
      if (
        currentDetail?.id === targetScanId &&
        ['completed', 'partial', 'failed', 'cancelled'].includes(currentDetail.status)
      ) {
        return;
      }
      const detail = await apiRequest<ScanPayload>(`/v1/scans/${targetScanId}`);
      if (
        current() &&
        (viewedScanIdRef.current === null || viewedScanIdRef.current === targetScanId)
      ) {
        latestScanDetailRef.current = detail;
        setLatestScanDetail(detail);
      }
    } catch {
      if (current())
        setScansError(
          'Scan history could not be refreshed. The last loaded results may be out of date.',
        );
    } finally {
      scanRequestsInFlight.current.delete(key);
    }
  }, []);

  const refreshIssues = useCallback(
    async (
      siteId: string,
      page = 1,
      status = '',
      impact = '',
      rule = '',
      route = '',
      search = '',
      sort = 'lastSeen',
      direction = 'desc',
    ) => {
      if (selectedSiteIdRef.current !== siteId) return;
      const generation = siteGenerationRef.current;
      const requestId = ++issueRequestRef.current;
      const current = () =>
        selectedSiteIdRef.current === siteId &&
        siteGenerationRef.current === generation &&
        issueRequestRef.current === requestId;
      setIssuesLoading(true);
      setIssuesError(null);
      const query = new URLSearchParams({ page: String(page), limit: '25', sort, direction });
      if (status) query.set('status', status);
      if (impact) query.set('impact', impact);
      if (rule) query.set('rule', rule);
      if (route) query.set('route', route);
      if (search) query.set('search', search);
      try {
        const payload = await apiRequest<IssueListPayload>(
          `/v1/sites/${siteId}/issues?${query.toString()}`,
        );
        if (!current()) return;
        setIssues(payload.items);
        setIssueTotal(payload.total);
      } catch {
        if (current())
          setIssuesError(
            'Issues could not be loaded. Retry before drawing conclusions from these results.',
          );
      } finally {
        if (current()) setIssuesLoading(false);
      }
    },
    [],
  );

  const refreshSiteDashboard = useCallback(async (siteId: string) => {
    if (selectedSiteIdRef.current !== siteId) return;
    const generation = siteGenerationRef.current;
    const requestId = ++summaryRequestRef.current;
    const current = () =>
      selectedSiteIdRef.current === siteId &&
      siteGenerationRef.current === generation &&
      summaryRequestRef.current === requestId;
    try {
      const [siteSummary, checklist] = await Promise.all([
        apiRequest<SiteDashboardPayload>(`/v1/sites/${siteId}/dashboard`),
        apiRequest<ManualCheckListPayload>(`/v1/sites/${siteId}/manual-checks`),
      ]);
      if (!current()) return;
      setSummaryError(null);
      setSiteDashboard(siteSummary);
      setManualChecks(checklist);
    } catch {
      if (current())
        setSummaryError(
          'Website summary and human checks could not be refreshed. Try again before relying on these counts.',
        );
    }
  }, []);

  const latestFinishedScanId =
    scans[0] && ['completed', 'partial', 'failed'].includes(scans[0].status) ? scans[0].id : null;
  useEffect(() => {
    if (latestFinishedScanId) void refreshSession().catch(() => undefined);
  }, [latestFinishedScanId, refreshSession]);

  useEffect(() => {
    selectedSiteIdRef.current = selectedSite?.id ?? null;
    setSelectedIssue(null);
  }, [selectedSite?.id]);

  useEffect(() => {
    if (route !== 'issues') {
      issueDetailRequestRef.current += 1;
      setSelectedIssue(null);
    }
  }, [route]);

  const selectedWebsiteId = selectedSite?.id ?? null;
  const siteDetailsReady = route !== 'sites';
  useEffect(() => {
    if (!selectedWebsiteId || !siteDetailsReady) return;
    void refreshScans(selectedWebsiteId, scanPage);
    const interval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void refreshScans(selectedWebsiteId, scanPage);
    }, 2_000);
    return () => window.clearInterval(interval);
  }, [refreshScans, scanPage, selectedWebsiteId, siteDetailsReady]);

  useEffect(() => {
    if (!selectedWebsiteId || route !== 'issues') return;
    void refreshIssues(
      selectedWebsiteId,
      issuePage,
      issueStatusFilter,
      issueImpactFilter,
      issueRuleFilter,
      issueRouteFilter,
      issueSearch,
      issueSort,
      issueDirection,
    );
  }, [
    issueDirection,
    issueImpactFilter,
    issuePage,
    issueRouteFilter,
    issueRuleFilter,
    issueSearch,
    issueSort,
    issueStatusFilter,
    latestFinishedScanId,
    refreshIssues,
    route,
    selectedWebsiteId,
  ]);

  useEffect(() => {
    if (selectedWebsiteId && siteDetailsReady) void refreshSiteDashboard(selectedWebsiteId);
  }, [latestFinishedScanId, refreshSiteDashboard, selectedWebsiteId, siteDetailsReady]);

  async function submitAuthentication(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (authSubmittingRef.current) return;
    authSubmittingRef.current = true;
    setAuthSubmitting(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    try {
      if (mode === 'forgot') {
        await apiRequest('/v1/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email: formText(form, 'email') }),
        });
        setAccountMessage(
          'If an account exists for that email, password reset instructions have been sent.',
        );
        return;
      }
      if (mode === 'reset' && resetLink) {
        await apiRequest('/v1/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({
            challengeId: resetLink.challengeId,
            token: resetLink.token,
            password: formText(form, 'password'),
            confirmPassword: formText(form, 'confirmPassword'),
          }),
        });
        setAccountMessage('Password reset successfully. Sign in with your new password.');
        setMode('signin');
        setResetLink(null);
        return;
      }
      const payload = {
        email: formText(form, 'email'),
        password: formText(form, 'password'),
        ...(mode === 'signup' ? { displayName: formText(form, 'displayName') } : {}),
      };
      await apiRequest(`/v1/auth/${mode === 'signup' ? 'signup' : 'login'}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      await refreshSession();
    } catch (caught) {
      const fallback =
        mode === 'forgot'
          ? 'The request could not be completed.'
          : mode === 'reset'
            ? 'The reset link is invalid or expired.'
            : 'Authentication failed.';
      setError(caught instanceof Error ? caught.message : fallback);
    } finally {
      authSubmittingRef.current = false;
      setAuthSubmitting(false);
    }
  }

  async function verifyEmailLink(): Promise<void> {
    if (!verificationLink || !beginAction('verify-email')) return;
    setError(null);
    try {
      await apiRequest('/v1/auth/email/verify', {
        method: 'POST',
        body: JSON.stringify(verificationLink),
      });
      setAccountMessage('Email verified successfully.');
      setVerificationLink(null);
      window.history.replaceState({}, '', window.location.pathname);
      await refreshSession().catch(() => setSession(null));
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Verification link expired or already used.',
      );
    } finally {
      finishAction('verify-email');
    }
  }

  async function resendVerification(): Promise<void> {
    if (!beginAction('resend-email')) return;
    setError(null);
    try {
      await apiRequest('/v1/auth/email/resend', { method: 'POST', body: JSON.stringify({}) });
      setAccountMessage(
        'A new verification email was sent. Please wait before requesting another.',
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Verification email could not be sent.');
    } finally {
      finishAction('resend-email');
    }
  }

  async function submitEmailChange(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!beginAction('change-email')) return;
    const form = new FormData(event.currentTarget);
    setError(null);
    try {
      await apiRequest('/v1/profile/email/change', {
        method: 'POST',
        body: JSON.stringify({
          email: formText(form, 'email'),
          currentPassword: formText(form, 'currentPassword'),
        }),
      });
      setAccountMessage(
        'A confirmation link was sent to the new email. Your current email remains active until verification.',
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Email change could not be started.');
    } finally {
      finishAction('change-email');
    }
  }

  async function submitPasswordChange(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!beginAction('change-password')) return;
    const form = new FormData(event.currentTarget);
    setError(null);
    try {
      await apiRequest('/v1/profile/password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: formText(form, 'currentPassword'),
          password: formText(form, 'password'),
          confirmPassword: formText(form, 'confirmPassword'),
        }),
      });
      setAccountMessage('Password changed. Other sessions were signed out.');
      await loadAccount();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Password could not be changed.');
    } finally {
      finishAction('change-password');
    }
  }

  async function submitProfile(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!beginAction('save-profile')) return;
    const form = new FormData(event.currentTarget);
    setError(null);
    try {
      await apiRequest('/v1/profile', {
        method: 'PATCH',
        body: JSON.stringify({ displayName: formText(form, 'displayName') }),
      });
      setAccountMessage('Profile updated.');
      await Promise.all([loadAccount(), refreshSession()]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Profile could not be updated.');
    } finally {
      finishAction('save-profile');
    }
  }

  async function revokeOtherSessions(): Promise<void> {
    if (!beginAction('revoke-sessions')) return;
    setError(null);
    try {
      await apiRequest('/v1/profile/sessions/revoke-others', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setAccountMessage('All other sessions were signed out.');
      await loadAccount();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Other sessions could not be signed out.',
      );
    } finally {
      finishAction('revoke-sessions');
    }
  }

  async function changeIssueStatus(issue: IssuePayload): Promise<void> {
    if (!selectedSite) return;
    if (issue.status !== 'ignored') {
      setConfirmationIntent({
        kind: 'ignore-issue',
        title: `Ignore “${issueGuidance(issue).title}”?`,
        description:
          'Ignoring removes this finding from the active workflow. It does not fix the issue or indicate accessibility compliance.',
        issue,
      });
      return;
    }
    await persistIssueStatus(issue);
  }

  async function persistIssueStatus(issue: IssuePayload): Promise<void> {
    if (!selectedSite) return;
    const generation = siteGenerationRef.current;
    const detailRequest = issueDetailRequestRef.current;
    setError(null);
    try {
      await apiRequest(`/v1/issues/${issue.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action: issue.status === 'ignored' ? 'unignore' : 'ignore' }),
      });
      if (siteGenerationRef.current !== generation) return;
      await Promise.all([
        refreshIssues(
          selectedSite.id,
          issuePage,
          issueStatusFilter,
          issueImpactFilter,
          issueRuleFilter,
          issueRouteFilter,
          issueSearch,
          issueSort,
          issueDirection,
        ),
        refreshSiteDashboard(selectedSite.id),
        refreshSession(),
      ]);
      if (selectedIssue?.id === issue.id) {
        const updated = await apiRequest<IssuePayload>(`/v1/issues/${issue.id}`);
        if (
          siteGenerationRef.current === generation &&
          issueDetailRequestRef.current === detailRequest
        )
          setSelectedIssue(updated);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Issue update failed.');
    }
  }

  async function viewIssue(issueId: string): Promise<void> {
    const siteId = selectedSiteIdRef.current;
    const generation = siteGenerationRef.current;
    const requestId = ++issueDetailRequestRef.current;
    const current = () =>
      selectedSiteIdRef.current === siteId &&
      generation === siteGenerationRef.current &&
      requestId === issueDetailRequestRef.current;
    setError(null);
    setSelectedIssue(null);
    try {
      const issue = await apiRequest<IssuePayload>(`/v1/issues/${issueId}`);
      if (current()) setSelectedIssue(issue);
    } catch (caught) {
      if (current())
        setError(caught instanceof Error ? caught.message : 'Issue detail failed to load.');
    }
  }

  async function viewScan(scanId: string): Promise<void> {
    const siteId = selectedSiteIdRef.current;
    const generation = siteGenerationRef.current;
    setError(null);
    viewedScanIdRef.current = scanId;
    try {
      const scan = await apiRequest<ScanPayload>(`/v1/scans/${scanId}`);
      if (
        selectedSiteIdRef.current === siteId &&
        viewedScanIdRef.current === scanId &&
        generation === siteGenerationRef.current
      ) {
        latestScanDetailRef.current = scan;
        setLatestScanDetail(scan);
      }
    } catch (caught) {
      if (siteGenerationRef.current === generation && viewedScanIdRef.current === scanId)
        setError(caught instanceof Error ? caught.message : 'Scan detail failed to load.');
    }
  }

  async function openScreenshot(artifactId: string): Promise<void> {
    setError(null);
    // Reserve the tab during the click, before the signed-URL request loses user activation.
    const opened = window.open('about:blank', '_blank');
    if (!opened) {
      setError('Allow a new tab to open screenshot evidence.');
      return;
    }
    opened.opener = null;
    try {
      const artifact = await apiRequest<{ accessUrl: string }>(
        `/v1/artifacts/${artifactId}/access`,
      );
      const accessUrl = safeHttpUrl(artifact.accessUrl);
      if (!accessUrl) throw new Error('Screenshot evidence is unavailable.');
      opened.location.replace(accessUrl);
    } catch (caught) {
      opened.close();
      setError(caught instanceof Error ? caught.message : 'Screenshot evidence is unavailable.');
    }
  }

  async function copyVerificationTag(): Promise<void> {
    if (!challenge) return;
    try {
      await navigator.clipboard.writeText(challenge.metaTag);
      setCopyConfirmed(true);
      window.setTimeout(() => setCopyConfirmed(false), 1800);
    } catch {
      setCopyConfirmed(false);
      setError('Copy was unavailable. Select the meta tag text and copy it manually.');
    }
  }

  async function updateManualCheck(
    event: FormEvent<HTMLFormElement>,
    manualCheckId: string,
  ): Promise<void> {
    event.preventDefault();
    const action = `manual-check:${manualCheckId}`;
    if (!selectedSite || !beginAction(action)) return;
    setError(null);
    const form = new FormData(event.currentTarget);
    try {
      await apiRequest(`/v1/manual-checks/${manualCheckId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: formText(form, 'status'),
          notes: formText(form, 'notes') || null,
        }),
      });
      await refreshSiteDashboard(selectedSite.id);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Manual review update failed.');
    } finally {
      finishAction(action);
    }
  }

  async function createOrganization(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (organizationCreatingRef.current) return;
    organizationCreatingRef.current = true;
    setOrganizationCreating(true);
    setError(null);
    try {
      await apiRequest('/v1/organizations', {
        method: 'POST',
        body: JSON.stringify({ name: organizationName }),
      });
      setOrganizationName('');
      await refreshSession();
      navigate('organization');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Organization creation failed.');
    } finally {
      organizationCreatingRef.current = false;
      setOrganizationCreating(false);
    }
  }

  async function switchOrganization(organizationId: string): Promise<void> {
    if (!beginAction('switch-organization')) return;
    workspaceTransitionRef.current = true;
    workspaceRequestRef.current += 1;
    setLoading(true);
    setError(null);
    selectedSiteIdRef.current = null;
    setSelectedSite(null);
    clearSiteData();
    try {
      await apiRequest('/v1/auth/active-organization', {
        method: 'POST',
        body: JSON.stringify({ organizationId }),
      });
      setChallenge(null);
      setVerificationMessage(null);
      setScans([]);
      await refreshSession(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Workspace switching failed.');
    } finally {
      workspaceTransitionRef.current = false;
      setLoading(false);
      finishAction('switch-organization');
    }
  }

  async function signOut(): Promise<void> {
    if (!beginAction('sign-out')) return;
    workspaceTransitionRef.current = true;
    workspaceRequestRef.current += 1;
    setError(null);
    try {
      await apiRequest('/v1/auth/logout', { method: 'POST' });
    } catch (caught) {
      if (!(caught instanceof ApiRequestError && caught.status === 401)) {
        setError(
          'Sign-out could not be confirmed. You may still be signed in. Check your connection and try again.',
        );
        workspaceTransitionRef.current = false;
        finishAction('sign-out');
        return;
      }
    }
    workspaceRequestRef.current += 1;
    activeWorkspaceRef.current = null;
    clearSiteData();
    setSession(null);
    setDashboard(null);
    setBilling(null);
    setSites([]);
    setSelectedSite(null);
    setScans([]);
    setIssues([]);
    setSiteDashboard(null);
    setManualChecks(null);
    setLatestScanDetail(null);
    latestScanDetailRef.current = null;
    setSelectedIssue(null);
    setProfile(null);
    setAccountSessions([]);
    setChallenge(null);
    selectedSiteIdRef.current = null;
    viewedScanIdRef.current = null;
    setAccountMessage(null);
    workspaceTransitionRef.current = false;
    finishAction('sign-out');
  }

  async function startCheckout(plan: 'starter' | 'growth' | 'agency'): Promise<void> {
    if (!beginAction('billing-checkout')) return;
    setError(null);
    try {
      const response = await apiRequest<{ checkoutUrl: string }>('/v1/billing/checkout', {
        method: 'POST',
        body: JSON.stringify({ plan }),
      });
      const url = safeHttpUrl(response.checkoutUrl);
      if (!url) throw new Error('The billing provider returned an invalid Checkout URL.');
      window.location.assign(url);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Checkout could not be started.');
      finishAction('billing-checkout');
    }
  }

  async function openBillingPortal(): Promise<void> {
    if (!beginAction('billing-portal')) return;
    setError(null);
    try {
      const response = await apiRequest<{ portalUrl: string }>('/v1/billing/portal', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      const url = safeHttpUrl(response.portalUrl);
      if (!url) throw new Error('The billing provider returned an invalid portal URL.');
      window.location.assign(url);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Billing portal could not be opened.');
      finishAction('billing-portal');
    }
  }

  function eraseActiveOrganization(): void {
    setConfirmationIntent({
      kind: 'erase-organization',
      title: 'Permanently erase organization data?',
      description:
        'This permanently removes the active organization’s websites, scans, findings, reviews, and stored screenshots. This action cannot be undone.',
    });
  }

  async function performOrganizationErasure(confirmation: string): Promise<void> {
    setError(null);
    try {
      await apiRequest('/v1/organization-erasure', {
        method: 'POST',
        body: JSON.stringify({ confirmation }),
      });
      setSelectedSite(null);
      setSites([]);
      setScans([]);
      setIssues([]);
      setSiteDashboard(null);
      setManualChecks(null);
      setLatestScanDetail(null);
      latestScanDetailRef.current = null;
      setSelectedIssue(null);
      navigate('overview');
      await refreshSession();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Organization erasure failed.');
    }
  }

  async function createSite(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!beginAction('create-site')) return;
    setError(null);
    const element = event.currentTarget;
    const form = new FormData(element);
    const organizationId = activeWorkspaceRef.current;
    try {
      const site = await apiRequest<SitePayload>('/v1/sites', {
        method: 'POST',
        body: JSON.stringify({ name: formText(form, 'name'), url: formText(form, 'url') }),
      });
      if (workspaceTransitionRef.current || activeWorkspaceRef.current !== organizationId) return;
      element.reset();
      chooseSite(site);
      setVerificationMessage('Website added. Get your verification tag to continue.');
      await refreshSession();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Website creation failed.');
    } finally {
      finishAction('create-site');
    }
  }

  async function updateSite(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!selectedSite || !beginAction('update-site')) return;
    setError(null);
    const form = new FormData(event.currentTarget);
    const generation = siteGenerationRef.current;
    try {
      const site = await apiRequest<SitePayload>(`/v1/sites/${selectedSite.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: formText(form, 'name') }),
      });
      if (siteGenerationRef.current !== generation) return;
      setSelectedSite(site);
      await refreshSession();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Website update failed.');
    } finally {
      finishAction('update-site');
    }
  }

  async function requestVerification(): Promise<void> {
    if (!selectedSite || !beginAction('request-verification')) return;
    const generation = siteGenerationRef.current;
    setError(null);
    setVerificationMessage(null);
    try {
      const next = await apiRequest<VerificationChallenge>(
        `/v1/sites/${selectedSite.id}/verification`,
        { method: 'POST' },
      );
      if (siteGenerationRef.current !== generation) return;
      setChallenge(next);
      setVerificationMessage('New challenge created. Add this exact meta tag to the home page.');
      await refreshSession();
    } catch (caught) {
      if (siteGenerationRef.current === generation)
        setError(caught instanceof Error ? caught.message : 'Challenge creation failed.');
    } finally {
      finishAction('request-verification');
    }
  }

  async function checkVerification(): Promise<void> {
    if (!selectedSite || !beginAction('check-verification')) return;
    const generation = siteGenerationRef.current;
    setError(null);
    setVerificationMessage(null);
    try {
      await apiRequest(`/v1/sites/${selectedSite.id}/verification/check`, { method: 'POST' });
      if (siteGenerationRef.current !== generation) return;
      setVerificationMessage('Ownership verified. AccessPulse will request reverification later.');
      await refreshSession();
    } catch (caught) {
      if (siteGenerationRef.current !== generation) return;
      setError(caught instanceof Error ? caught.message : 'Verification check failed.');
      await refreshSession().catch(() => undefined);
    } finally {
      finishAction('check-verification');
    }
  }

  function archiveSite(): void {
    if (!selectedSite) return;
    setConfirmationIntent({
      kind: 'archive-site',
      title: `Archive ${selectedSite.name}?`,
      description:
        'New scans will stop for this website. Existing scan history, findings, and evidence will be retained.',
    });
  }

  async function performSiteArchive(): Promise<void> {
    if (!selectedSite) return;
    setError(null);
    try {
      await apiRequest(`/v1/sites/${selectedSite.id}`, { method: 'DELETE' });
      setSelectedSite(null);
      setChallenge(null);
      setVerificationMessage(null);
      navigate('sites');
      await refreshSession();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Website archival failed.');
    }
  }

  async function confirmPendingAction(confirmation?: string): Promise<void> {
    if (!confirmationIntent || confirmationBusy) return;
    setConfirmationBusy(true);
    try {
      if (confirmationIntent.kind === 'erase-organization') {
        if (confirmation !== 'ERASE ORGANIZATION') return;
        await performOrganizationErasure(confirmation);
      } else if (confirmationIntent.kind === 'archive-site') {
        await performSiteArchive();
      } else if (confirmationIntent.kind === 'ignore-issue') {
        await persistIssueStatus(confirmationIntent.issue);
      } else {
        await revokeOtherSessions();
      }
      setConfirmationIntent(null);
    } finally {
      setConfirmationBusy(false);
    }
  }

  async function runScan(): Promise<void> {
    if (!selectedSite || selectedSite.status !== 'active' || activeScan || !beginAction('run-scan'))
      return;
    setError(null);
    const generation = siteGenerationRef.current;
    setScanRequesting(true);
    viewedScanIdRef.current = null;
    scanIdempotencyKey.current ??= crypto.randomUUID();
    try {
      await apiRequest<ScanPayload>(`/v1/sites/${selectedSite.id}/scans`, {
        method: 'POST',
        headers: { 'Idempotency-Key': scanIdempotencyKey.current },
        body: JSON.stringify({}),
      });
      if (siteGenerationRef.current !== generation) return;
      scanIdempotencyKey.current = null;
      setScanPage(1);
      setIssuePage(1);
      await refreshScans(selectedSite.id, 1);
      await refreshIssues(
        selectedSite.id,
        1,
        issueStatusFilter,
        issueImpactFilter,
        issueRuleFilter,
        issueRouteFilter,
        issueSearch,
        issueSort,
        issueDirection,
      );
      await refreshSession();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Scan request failed.');
      await refreshScans(selectedSite.id, scanPage).catch(() => undefined);
    } finally {
      setScanRequesting(false);
      finishAction('run-scan');
    }
  }

  if (loading) {
    return (
      <main className="centered-message">
        <div className="loading-card" role="status" aria-live="polite">
          <span className="loading-mark" aria-hidden="true">
            AP
          </span>
          <h1>Preparing your workspace…</h1>
          <p>{PRODUCT_DISCLAIMER}</p>
        </div>
      </main>
    );
  }

  if (!session) {
    return (
      <main className="auth-layout">
        <header className="auth-navigation">
          <a className="brand" href="#accesspulse-title">
            <span className="brand-mark" aria-hidden="true">
              AP
            </span>
            <span>AccessPulse</span>
          </a>
          <nav aria-label="Public navigation">
            <a href="#product-tour">Product</a>
            <a href="#accessibility-workflow">Workflow</a>
            <a href="#client-reports">Reports</a>
            <a href="#security-boundary">Security</a>
            <a href="#contact">Contact</a>
          </nav>
          <div className="auth-navigation-actions">
            <button className="text-button" type="button" onClick={() => setMode('signin')}>
              Sign in
            </button>
            <button type="button" onClick={() => setMode('signup')}>
              Get started <span aria-hidden="true">→</span>
            </button>
          </div>
        </header>
        <section className="auth-intro" id="platform" aria-labelledby="accesspulse-title">
          <div className="auth-story">
            <p className="eyebrow auth-eyebrow">
              <span aria-hidden="true" /> Accessibility monitoring your whole team can use
            </p>
            <h1 id="accesspulse-title">
              Find the barriers. <em>Prove the progress.</em>
            </h1>
            <p className="auth-lede">
              Turn website scans into a clear remediation workflow—with plain-language issues,
              private screenshot evidence, human review, and client-ready action plans.
            </p>
            <div className="auth-trust-grid" aria-label="AccessPulse capabilities">
              <span>
                <AppIcon name="scans" /> Bounded monitoring
              </span>
              <span>
                <AppIcon name="evidence" /> Reproducible evidence
              </span>
              <span>
                <AppIcon name="review" /> Human review workflow
              </span>
            </div>
            <div className="auth-cta-row">
              <button type="button" onClick={() => setMode('signup')}>
                Create your workspace <span aria-hidden="true">→</span>
              </button>
              <a className="secondary-button button-link" href="#product-tour">
                See how it works
              </a>
            </div>
            <p className="auth-cta-note">
              Start on the free plan · No payment details to create an account
            </p>
            <div className="notice" id="security-boundary" role="note">
              <AppIcon name="shield" />
              <div>
                <strong>Automation supports—not replaces—expert review</strong>
                <p>{PRODUCT_DISCLAIMER}</p>
              </div>
            </div>
          </div>
        </section>
        <section className="auth-visual-stage" aria-label="AccessPulse product preview">
          <CommerceMonitoringScene />
          <section className="auth-card" id="secure-signin" aria-labelledby="auth-title">
            <div className="auth-card-heading">
              <div className="auth-card-icon" aria-hidden="true">
                <AppIcon name="shield" />
              </div>
              <span className="secure-session-label">
                <AppIcon name="check" /> Secure account access
              </span>
            </div>
            <p className="eyebrow">
              {mode === 'signup'
                ? 'Create your account'
                : mode === 'forgot' || mode === 'reset'
                  ? 'Account recovery'
                  : 'Welcome back'}
            </p>
            <h2 id="auth-title">
              {mode === 'signup'
                ? 'Start with AccessPulse'
                : mode === 'forgot'
                  ? 'Forgot password'
                  : mode === 'reset'
                    ? 'Choose a new password'
                    : 'Sign in to your workspace'}
            </h2>
            {accountMessage ? (
              <p className="notice" role="status">
                {accountMessage}
              </p>
            ) : null}
            {error ? (
              <p className="form-error" role="alert">
                {error}
              </p>
            ) : null}
            <form onSubmit={(event) => void submitAuthentication(event)}>
              {mode === 'signup' ? (
                <label>
                  Name
                  <input
                    name="displayName"
                    autoComplete="name"
                    required
                    maxLength={80}
                    placeholder="e.g. Alex Merchant"
                  />
                </label>
              ) : null}
              {mode !== 'reset' ? (
                <label>
                  Email
                  <input
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                    maxLength={254}
                    placeholder="name@company.com"
                  />
                </label>
              ) : null}
              {mode !== 'forgot' ? (
                <label>
                  {mode === 'reset' ? 'New password' : 'Password'}
                  <input
                    name="password"
                    type="password"
                    autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                    required
                    minLength={12}
                    maxLength={128}
                    placeholder="At least 12 characters"
                  />
                </label>
              ) : null}
              {mode === 'reset' ? (
                <label>
                  Confirm new password
                  <input
                    name="confirmPassword"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={12}
                    maxLength={128}
                    placeholder="Re-enter new password"
                  />
                </label>
              ) : null}
              <button type="submit" disabled={authSubmitting} aria-busy={authSubmitting}>
                {authSubmitting
                  ? 'Please wait…'
                  : mode === 'signup'
                    ? 'Create account'
                    : mode === 'forgot'
                      ? 'Send reset instructions'
                      : mode === 'reset'
                        ? 'Reset password'
                        : 'Sign in'}
              </button>
            </form>
            {mode === 'signin' ? (
              <div className="auth-secondary-actions">
                <button className="text-button" type="button" onClick={() => setMode('forgot')}>
                  Forgot password?
                </button>
                <button className="text-button" type="button" onClick={() => setMode('signup')}>
                  New to AccessPulse? Create an account
                </button>
              </div>
            ) : (
              <button className="text-button" type="button" onClick={() => setMode('signin')}>
                Back to sign in
              </button>
            )}
          </section>
        </section>
        <section className="auth-proof-strip" aria-label="AccessPulse product principles">
          <div>
            <AppIcon name="scans" />
            <span>
              <strong>Bounded automation</strong>
              <small>Public same-origin monitoring</small>
            </span>
          </div>
          <div>
            <AppIcon name="evidence" />
            <span>
              <strong>Private evidence</strong>
              <small>Reproducible and time-bound</small>
            </span>
          </div>
          <div>
            <AppIcon name="review" />
            <span>
              <strong>Knowledgeable review</strong>
              <small>Human judgment remains required</small>
            </span>
          </div>
          <div>
            <AppIcon name="shield" />
            <span>
              <strong>Tenant-safe by design</strong>
              <small>Security at every product boundary</small>
            </span>
          </div>
        </section>
        <section className="marketing-audience" aria-labelledby="audience-title">
          <p id="audience-title">Built for teams responsible for the customer experience</p>
          <ul>
            <li>Agencies</li>
            <li>Ecommerce teams</li>
            <li>SaaS teams</li>
            <li>Accessibility leaders</li>
            <li>Developers</li>
          </ul>
        </section>
        <section
          className="marketing-section marketing-product"
          id="product-tour"
          aria-labelledby="product-title"
        >
          <div className="marketing-section-heading">
            <p className="eyebrow">A calmer way to remediate</p>
            <h2 id="product-title">From noisy test output to work people can actually finish.</h2>
            <p>
              AccessPulse separates the decision from the implementation detail. Customers see what
              matters, developers get the evidence, and teams keep one shared record of what
              changed.
            </p>
          </div>
          <div className="marketing-feature-grid">
            <article className="marketing-feature marketing-feature-primary">
              <span className="marketing-feature-icon">
                <AppIcon name="issues" />
              </span>
              <p className="eyebrow">Clear findings</p>
              <h3>Understand the problem before opening developer tools.</h3>
              <p>
                Every issue leads with a plain-language title, severity, affected page, impact, and
                practical fix.
              </p>
              <div className="marketing-issue-demo" aria-label="Example accessibility finding">
                <span className="status status-regressed">Regressed</span>
                <strong>An image needs a text alternative</strong>
                <small>/products/summer-collection</small>
                <p>
                  <b>How to fix</b> Add concise alternative text that communicates the image’s
                  purpose.
                </p>
                <span>
                  Technical details <span aria-hidden="true">⌄</span>
                </span>
              </div>
            </article>
            <article className="marketing-feature">
              <span className="marketing-feature-icon">
                <AppIcon name="scans" />
              </span>
              <p className="eyebrow">Reliable lifecycle</p>
              <h3>Know what opened, what was fixed, and what came back.</h3>
              <p>
                Comparable rescans track open, fixed, regressed, and ignored work without turning
                partial coverage into false confidence.
              </p>
              <div className="lifecycle-demo" aria-label="Issue lifecycle example">
                <span>
                  <i /> Open
                </span>
                <span>
                  <i /> Fixed
                </span>
                <span>
                  <i /> Regressed
                </span>
              </div>
            </article>
            <article className="marketing-feature">
              <span className="marketing-feature-icon">
                <AppIcon name="review" />
              </span>
              <p className="eyebrow">Human judgment</p>
              <h3>Keep the checks automation cannot answer in the same workflow.</h3>
              <p>
                Document keyboard, screen-reader, content, and task-flow review alongside automated
                findings—without pretending they are interchangeable.
              </p>
              <div className="review-demo" aria-hidden="true">
                <span className="review-demo-check">✓</span>
                <span>
                  <strong>Keyboard navigation</strong>
                  <small>Reviewed by a team member</small>
                </span>
              </div>
            </article>
          </div>
        </section>
        <section
          className="marketing-section marketing-workflow"
          id="accessibility-workflow"
          aria-labelledby="workflow-title"
        >
          <div className="marketing-section-heading marketing-section-heading-light">
            <p className="eyebrow">One guided workflow</p>
            <h2 id="workflow-title">A direct path from website to verified progress.</h2>
            <p>
              No specialist vocabulary is required to get started. The interface teaches each step
              and reveals technical detail when it becomes useful.
            </p>
          </div>
          <ol className="marketing-steps">
            <li>
              <span>01</span>
              <div>
                <AppIcon name="sites" />
                <h3>Add your website</h3>
                <p>Enter one public website origin and give it a recognizable name.</p>
              </div>
            </li>
            <li>
              <span>02</span>
              <div>
                <AppIcon name="shield" />
                <h3>Verify ownership</h3>
                <p>Add one secure meta tag so only authorized teams can run scans.</p>
              </div>
            </li>
            <li>
              <span>03</span>
              <div>
                <AppIcon name="scans" />
                <h3>Scan safely</h3>
                <p>
                  Bounded, same-origin crawling checks public pages and retains private evidence.
                </p>
              </div>
            </li>
            <li>
              <span>04</span>
              <div>
                <AppIcon name="issues" />
                <h3>Fix and confirm</h3>
                <p>Prioritize issues, assign human checks, rescan, and see what changed.</p>
              </div>
            </li>
          </ol>
        </section>
        <section
          className="marketing-section report-showcase"
          id="client-reports"
          aria-labelledby="reports-title"
        >
          <div className="report-showcase-copy">
            <p className="eyebrow">Client-ready output</p>
            <h2 id="reports-title">Turn a scan into a report worth acting on.</h2>
            <p>
              Prepare a branded accessibility action plan with prioritized fixes, scan context,
              embedded screenshots, and an honest next-step plan.
            </p>
            <ul className="marketing-check-list">
              <li>
                <AppIcon name="check" /> Plain-language remediation priorities
              </li>
              <li>
                <AppIcon name="check" /> Private evidence embedded for secure sharing
              </li>
              <li>
                <AppIcon name="check" /> HTML download and print-ready PDF
              </li>
              <li>
                <AppIcon name="check" /> Clear scope and human-review limitations
              </li>
            </ul>
            <button type="button" onClick={() => setMode('signup')}>
              Create your first action plan <span aria-hidden="true">→</span>
            </button>
          </div>
          <div className="report-paper" aria-label="Example client accessibility action plan">
            <div className="report-paper-cover">
              <span>AP</span>
              <small>AccessPulse Studio / Client briefing</small>
              <h3>
                Accessibility
                <br />
                action plan.
              </h3>
              <p>Prepared for Northstar Commerce</p>
            </div>
            <div className="report-paper-body">
              <p className="eyebrow">What we found</p>
              <strong>A practical starting point for remediation</strong>
              <div>
                <span>
                  <b>12</b> pages checked
                </span>
                <span>
                  <b>7</b> priorities
                </span>
                <span>
                  <b>0</b> failed pages
                </span>
              </div>
              <hr />
              <small>01 &nbsp; An image needs a text alternative</small>
            </div>
          </div>
        </section>
        <section
          className="marketing-section trust-section"
          id="trust"
          aria-labelledby="trust-title"
        >
          <div className="marketing-section-heading">
            <p className="eyebrow">Trust is a product feature</p>
            <h2 id="trust-title">Evidence stays private. Access stays scoped.</h2>
            <p>AccessPulse is built around the boundaries a monitoring platform should respect.</p>
          </div>
          <div className="trust-grid">
            <article>
              <AppIcon name="shield" />
              <h3>Verified ownership</h3>
              <p>One secure verification flow controls which public websites a team may scan.</p>
            </article>
            <article>
              <AppIcon name="evidence" />
              <h3>Private evidence</h3>
              <p>Screenshot access is time-bound and authorized against the active organization.</p>
            </article>
            <article>
              <AppIcon name="sites" />
              <h3>Tenant isolation</h3>
              <p>Organization scope is enforced at authorization and data-query boundaries.</p>
            </article>
            <article>
              <AppIcon name="review" />
              <h3>Honest results</h3>
              <p>
                Automated testing is never presented as certification or a complete human
                assessment.
              </p>
            </article>
          </div>
        </section>
        <section
          className="marketing-section marketing-support"
          id="contact"
          aria-labelledby="contact-title"
        >
          <div className="marketing-support-copy">
            <p className="eyebrow">Real help from AccessPulse</p>
            <h2 id="contact-title">Questions, feedback, or something not working?</h2>
            <p>
              Send the team enough context to help. The form only confirms success after the
              configured support delivery service accepts your message.
            </p>
            <div className="support-promise">
              <AppIcon name="shield" />
              <span>
                <strong>Honest delivery status</strong>
                <small>
                  If support delivery is unavailable, AccessPulse tells you clearly and does not
                  claim the message was sent.
                </small>
              </span>
            </div>
          </div>
          <SupportForm request={apiRequest} compact />
        </section>
        <section className="marketing-final-cta" aria-labelledby="final-cta-title">
          <div>
            <p className="eyebrow">Make accessibility progress visible</p>
            <h2 id="final-cta-title">
              Start with one website.
              <br />
              Leave with a clear next step.
            </h2>
            <p>
              Add a site, verify ownership, run a scan, and turn the results into work your team or
              client can understand.
            </p>
          </div>
          <div className="marketing-final-actions">
            <button type="button" onClick={() => setMode('signup')}>
              Create your workspace <span aria-hidden="true">→</span>
            </button>
            <a href="#secure-signin">Already have an account? Sign in</a>
          </div>
        </section>
        <footer className="marketing-footer">
          <a className="brand" href="#accesspulse-title">
            <span className="brand-mark" aria-hidden="true">
              AP
            </span>
            <span>AccessPulse</span>
          </a>
          <p>Accessibility monitoring with evidence and human review.</p>
          <a href="#security-boundary">Responsible automation</a>
          <a href="#contact">Contact support</a>
        </footer>
      </main>
    );
  }

  if (session.user.emailVerificationRequired && !session.user.emailVerifiedAt) {
    return (
      <main className="centered-message">
        <section className="auth-card verification-card" aria-labelledby="verify-title">
          <div className="verification-graphic" aria-hidden="true">
            <AppIcon name="mail" />
            <span>
              <AppIcon name="check" />
            </span>
          </div>
          <p className="eyebrow">Account verification</p>
          <h1 id="verify-title">Verify your email</h1>
          <p className="verification-lede">
            Confirm your address to protect your workspace and continue to AccessPulse.
          </p>
          <div className="recipient-chip">
            <AppIcon name="mail" />
            <span>
              Verification sent to <strong>{session.user.email}</strong>
            </span>
          </div>
          <p className="muted-copy">
            Product and organization data remain unavailable until this address is verified.
          </p>
          {accountMessage ? (
            <p role="status" className="notice">
              {accountMessage}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="form-error">
              {error}
            </p>
          ) : null}
          {verificationLink ? (
            <button
              type="button"
              disabled={pendingAction === 'verify-email'}
              aria-busy={pendingAction === 'verify-email'}
              onClick={() => void verifyEmailLink()}
            >
              {pendingAction === 'verify-email' ? 'Verifying…' : 'Verify email'}
            </button>
          ) : null}
          <button
            type="button"
            className="secondary-button"
            disabled={pendingAction === 'resend-email'}
            aria-busy={pendingAction === 'resend-email'}
            onClick={() => void resendVerification()}
          >
            {pendingAction === 'resend-email' ? 'Sending…' : 'Resend verification email'}
          </button>
          <details>
            <summary>Change email</summary>
            <form onSubmit={(event) => void submitEmailChange(event)}>
              <label>
                New email
                <input
                  name="email"
                  type="email"
                  required
                  maxLength={254}
                  placeholder="new-address@company.com"
                />
              </label>
              <label>
                Current password
                <input
                  name="currentPassword"
                  type="password"
                  autoComplete="current-password"
                  required
                  minLength={12}
                  placeholder="Enter current password"
                />
              </label>
              <button type="submit" disabled={pendingAction === 'change-email'}>
                {pendingAction === 'change-email' ? 'Sending…' : 'Send confirmation to new email'}
              </button>
            </form>
          </details>
          <button type="button" className="text-button" onClick={() => void signOut()}>
            Sign out
          </button>
        </section>
      </main>
    );
  }

  if (route === 'support') {
    return (
      <main className="app-shell support-page-shell">
        <a className="skip-link" href="#support-content">
          Skip to support form
        </a>
        <header className="app-header">
          <button className="brand text-button" type="button" onClick={() => navigate('overview')}>
            <span className="brand-mark" aria-hidden="true">
              AP
            </span>{' '}
            AccessPulse
          </button>
          <button className="secondary-button" type="button" onClick={() => navigate('overview')}>
            Back to workspace
          </button>
        </header>
        <section id="support-content" className="dashboard support-page" tabIndex={-1}>
          <div className="support-page-intro">
            <p className="eyebrow">AccessPulse support</p>
            <h1>How can we help?</h1>
            <p>
              Tell us what you were trying to do and what happened. If message delivery is
              unavailable, we will say so clearly and your form will remain available to try again.
            </p>
            <div className="support-principles" aria-label="Support request guidance">
              <span>
                <AppIcon name="check" /> Include the website or feature involved
              </span>
              <span>
                <AppIcon name="check" /> Describe the result you expected
              </span>
              <span>
                <AppIcon name="shield" /> Never share passwords or secret keys
              </span>
            </div>
          </div>
          <div className="card support-page-card">
            <SupportForm
              request={apiRequest}
              defaultName={session.user.displayName ?? ''}
              defaultEmail={session.user.email}
            />
          </div>
        </section>
      </main>
    );
  }

  if (accountView === 'profile' || accountView === 'security') {
    return (
      <main className="app-shell">
        <a className="skip-link" href="#account-content">
          Skip to account settings
        </a>
        <header className="app-header">
          <button className="brand text-button" type="button" onClick={() => navigate('overview')}>
            <span className="brand-mark" aria-hidden="true">
              AP
            </span>{' '}
            AccessPulse
          </button>
          <details className="user-menu">
            <summary aria-label="Open account menu">
              <span className="account-avatar" aria-hidden="true">
                {(session.user.displayName ?? session.user.email).charAt(0).toUpperCase()}
              </span>
              <span>{session.user.displayName ?? session.user.email}</span>
            </summary>
            <nav aria-label="Account menu">
              <button type="button" onClick={() => navigate('profile')}>
                My Profile
              </button>
              <button type="button" onClick={() => navigate('security')}>
                Security
              </button>
              <button type="button" onClick={() => navigate('support')}>
                Contact support
              </button>
              <button type="button" onClick={() => showWorkspaceSection('organization')}>
                Organization
              </button>
              <button type="button" onClick={() => showWorkspaceSection('billing')}>
                Billing
              </button>
              <button type="button" onClick={() => void signOut()}>
                Sign out
              </button>
            </nav>
          </details>
        </header>
        <section id="account-content" className="dashboard account-settings" tabIndex={-1}>
          <div className="page-heading">
            <div>
              <p className="eyebrow">Account settings</p>
              <h1>{accountView === 'profile' ? 'My Profile' : 'Security'}</h1>
              <p>
                {accountView === 'profile'
                  ? 'Manage the identity attached to your AccessPulse account.'
                  : 'Protect your account, password, and active sessions.'}
              </p>
            </div>
            <nav className="section-tabs" aria-label="Account settings sections">
              <button
                className={accountView === 'profile' ? 'active' : ''}
                type="button"
                onClick={() => navigate('profile')}
              >
                Profile
              </button>
              <button
                className={accountView === 'security' ? 'active' : ''}
                type="button"
                onClick={() => navigate('security')}
              >
                Security
              </button>
            </nav>
          </div>
          {accountMessage ? (
            <p className="notice" role="status">
              {accountMessage}
            </p>
          ) : null}
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          {!profile ? (
            <p role="status">Loading account details…</p>
          ) : accountView === 'profile' ? (
            <>
              <section className="card settings-card">
                <div className="settings-card-heading">
                  <span>
                    <AppIcon name="organization" />
                  </span>
                  <div>
                    <h2>Personal information</h2>
                    <p>Your name is shown to members of your organizations.</p>
                  </div>
                </div>
                <form
                  key={`${profile.id}:${profile.displayName ?? ''}`}
                  onSubmit={(event) => void submitProfile(event)}
                >
                  <label>
                    Display name
                    <input
                      name="displayName"
                      defaultValue={profile.displayName ?? ''}
                      required
                      maxLength={80}
                    />
                  </label>
                  <button type="submit" disabled={pendingAction === 'save-profile'}>
                    {pendingAction === 'save-profile' ? 'Saving…' : 'Save profile'}
                  </button>
                </form>
                <p>
                  Account created{' '}
                  <time dateTime={profile.createdAt}>{formatUtcDate(profile.createdAt)}</time>
                </p>
              </section>
              <section className="card settings-card">
                <div className="settings-card-heading">
                  <span>
                    <AppIcon name="mail" />
                  </span>
                  <div>
                    <h2>Email verification</h2>
                    <p>Your verified address protects account recovery and access.</p>
                  </div>
                </div>
                <p>
                  <a href={`mailto:${profile.email}`}>{profile.email}</a>{' '}
                  <StatusBadge value={profile.emailVerifiedAt ? 'verified' : 'not_verified'} />
                </p>
                <form onSubmit={(event) => void submitEmailChange(event)}>
                  <label>
                    New email
                    <input
                      name="email"
                      type="email"
                      required
                      maxLength={254}
                      placeholder="new-address@company.com"
                    />
                  </label>
                  <label>
                    Current password
                    <input
                      name="currentPassword"
                      type="password"
                      autoComplete="current-password"
                      required
                      minLength={12}
                      placeholder="Enter current password"
                    />
                  </label>
                  <button type="submit" disabled={pendingAction === 'change-email'}>
                    {pendingAction === 'change-email' ? 'Sending…' : 'Verify a new email'}
                  </button>
                </form>
              </section>
            </>
          ) : (
            <>
              <section className="card settings-card">
                <div className="settings-card-heading">
                  <span>
                    <AppIcon name="shield" />
                  </span>
                  <div>
                    <h2>Password</h2>
                    <p>Use a unique password with at least 12 characters.</p>
                  </div>
                </div>
                <form onSubmit={(event) => void submitPasswordChange(event)}>
                  <label>
                    Current password
                    <input
                      name="currentPassword"
                      type="password"
                      autoComplete="current-password"
                      required
                      minLength={12}
                      placeholder="Enter current password"
                    />
                  </label>
                  <label>
                    New password
                    <input
                      name="password"
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={12}
                      maxLength={128}
                      placeholder="At least 12 characters"
                    />
                  </label>
                  <label>
                    Confirm new password
                    <input
                      name="confirmPassword"
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={12}
                      maxLength={128}
                      placeholder="Re-enter new password"
                    />
                  </label>
                  <button type="submit" disabled={pendingAction === 'change-password'}>
                    {pendingAction === 'change-password' ? 'Updating…' : 'Change password'}
                  </button>
                </form>
              </section>
              <section className="card settings-card">
                <div className="settings-card-heading">
                  <span>
                    <AppIcon name="scans" />
                  </span>
                  <div>
                    <h2>Sessions</h2>
                    <p>Review where your AccessPulse account is currently active.</p>
                  </div>
                </div>
                <ul>
                  {accountSessions.map((item) => (
                    <li key={item.id}>
                      {item.current ? 'Current session' : 'Other session'} · last active{' '}
                      <time dateTime={item.lastUsedAt}>{formatUtcDateTime(item.lastUsedAt)}</time>
                    </li>
                  ))}
                </ul>
                {accountSessions.filter((item) => !item.current).length === 0 ? (
                  <p className="muted-copy">No other active sessions were found.</p>
                ) : null}
                <button
                  type="button"
                  disabled={accountSessions.every((item) => item.current)}
                  onClick={() =>
                    setConfirmationIntent({
                      kind: 'revoke-sessions',
                      title: 'Sign out all other sessions?',
                      description:
                        'Your current session will remain active. Every other session will need to sign in again.',
                    })
                  }
                >
                  Sign out all other sessions
                </button>
                <button type="button" className="secondary-button" onClick={() => void signOut()}>
                  Sign out current session
                </button>
              </section>
            </>
          )}
          <div className="notice">
            <strong>Assessment reminder</strong>
            <p>{PRODUCT_DISCLAIMER}</p>
          </div>
        </section>
        <ConfirmationDialog
          intent={confirmationIntent}
          busy={confirmationBusy}
          onCancel={() => setConfirmationIntent(null)}
          onConfirm={(confirmation) => void confirmPendingAction(confirmation)}
        />
      </main>
    );
  }

  const pageCopy = dashboard
    ? workspacePageCopy(route, dashboard.organization.name, sites.length > 0, Boolean(selectedSite))
    : null;
  const pageHeading = pageCopy ? (
    <div className="page-heading" id={route === 'overview' ? 'overview' : undefined}>
      <div>
        <p className="eyebrow">{pageCopy.eyebrow}</p>
        <h1 id="dashboard-title">{pageCopy.title}</h1>
        <p>{pageCopy.description}</p>
      </div>
      {pageCopy.action ? (
        <a className="button-link" href="#sites">
          {pageCopy.action}
        </a>
      ) : null}
    </div>
  ) : null;

  return (
    <main className="app-shell">
      <a className="skip-link" href="#workspace-content">
        Skip to dashboard content
      </a>
      <div className="workspace-layout" id="workspace">
        <aside className="app-sidebar">
          <a className="brand sidebar-brand" href="#workspace-content">
            <span className="brand-mark" aria-hidden="true">
              AP
            </span>
            <span>AccessPulse</span>
          </a>
          <nav className="primary-nav" aria-label="Primary navigation">
            <a
              href="#overview"
              data-mobile-label="Home"
              aria-label="Overview"
              aria-current={route === 'overview' ? 'page' : undefined}
            >
              <AppIcon name="overview" />
              <span>Overview</span>
            </a>
            <a
              href="#sites"
              data-mobile-label="Websites"
              aria-label="Websites"
              aria-current={
                ['sites', 'site-overview', 'site-settings'].includes(route) ? 'page' : undefined
              }
            >
              <AppIcon name="sites" />
              <span>Websites</span>
            </a>
            <span className="nav-section-label">Monitor</span>
            <a
              href="#scans"
              data-mobile-hidden="true"
              aria-label="Scans"
              aria-current={route === 'scans' ? 'page' : undefined}
            >
              <AppIcon name="scans" />
              <span>Scans</span>
            </a>
            <a
              href="#issues"
              data-mobile-label="Issues"
              aria-label="Issues"
              aria-current={route === 'issues' ? 'page' : undefined}
            >
              <AppIcon name="issues" />
              <span>Issues</span>
            </a>
            <a
              href="#manual-review"
              data-mobile-label="Review"
              aria-label="Human Review"
              aria-current={route === 'manual-review' ? 'page' : undefined}
            >
              <AppIcon name="review" />
              <span>Human Review</span>
            </a>
            <a
              href="#evidence"
              data-mobile-hidden="true"
              aria-label="Evidence"
              aria-current={route === 'evidence' ? 'page' : undefined}
            >
              <AppIcon name="evidence" />
              <span>Evidence</span>
            </a>
            <span className="nav-section-label">Manage</span>
            <a
              href="#billing"
              data-mobile-hidden="true"
              aria-label="Billing"
              aria-current={route === 'billing' ? 'page' : undefined}
            >
              <AppIcon name="billing" />
              <span>Billing</span>
            </a>
            <a
              href="#organization"
              data-mobile-label="Team"
              aria-label="Team & organization"
              aria-current={route === 'organization' ? 'page' : undefined}
            >
              <AppIcon name="organization" />
              <span>Team & organization</span>
            </a>
            <a href="#support" data-mobile-hidden="true" aria-label="Contact support">
              <AppIcon name="mail" />
              <span>Support</span>
            </a>
          </nav>
          <div className="sidebar-context">
            <span className="sidebar-label">Workspace</span>
            <select
              id="organization-selector"
              aria-label="Current organization"
              value={session.activeOrganizationId ?? ''}
              disabled={pendingAction === 'switch-organization'}
              onChange={(event) => void switchOrganization(event.target.value)}
            >
              <option value="" disabled>
                Select an organization
              </option>
              {session.organizations.map(({ organization, role }) => (
                <option key={organization.id} value={organization.id}>
                  {organization.name} · {role}
                </option>
              ))}
            </select>
          </div>
          <div className="sidebar-spacer" />
          <details className="sidebar-account user-menu">
            <summary aria-label="Open account menu">
              <span className="account-avatar" aria-hidden="true">
                {(session.user.displayName ?? session.user.email).charAt(0).toUpperCase()}
              </span>
              <span className="account-summary">
                <strong>{session.user.displayName ?? session.user.email}</strong>
                <small>{session.user.email}</small>
              </span>
            </summary>
            <nav aria-label="Account menu">
              <button type="button" onClick={() => navigate('profile')}>
                My Profile
              </button>
              <button type="button" onClick={() => navigate('security')}>
                Security
              </button>
              <button type="button" onClick={() => navigate('support')}>
                Contact support
              </button>
              <a href="#organization">Team &amp; organization</a>
              <a href="#billing">Billing</a>
              <button type="button" onClick={() => void signOut()}>
                Sign out
              </button>
            </nav>
          </details>
        </aside>
        <div className="app-frame">
          <header className="app-header">
            <div>
              <span className="topbar-label">Current workspace</span>
              <strong>{dashboard?.organization.name ?? 'Select an organization'}</strong>
            </div>
            <div className="topbar-actions">
              {activeScan ? (
                <a
                  href="#scans"
                  className="header-live-scan-badge"
                  aria-label="Scan in progress, view scan details"
                  title={
                    selectedSite ? `Scan running for ${selectedSite.name}` : 'Scan in progress'
                  }
                >
                  <span className="scan-live-pulse" aria-hidden="true" />
                  <span className="header-live-scan-text">
                    Scan running{selectedSite ? ` · ${selectedSite.name}` : ''}
                  </span>
                </a>
              ) : null}
              {selectedSite?.status === 'active' ? <StatusBadge value="monitoring_ready" /> : null}
              <button
                type="button"
                className="secondary-button"
                onClick={() => navigate('profile')}
                aria-label="Open My Profile"
              >
                <span className="account-avatar" aria-hidden="true">
                  {(session.user.displayName ?? session.user.email).charAt(0).toUpperCase()}
                </span>
              </button>
            </div>
          </header>
          <section
            id="workspace-content"
            className={`dashboard route-${route}`}
            aria-labelledby="dashboard-title"
            tabIndex={-1}
          >
            {error ? (
              <p className="form-error" role="alert">
                {error}
              </p>
            ) : null}
            {!dashboard ? (
              <div className="page-heading">
                <div>
                  <p className="eyebrow">Workspace setup</p>
                  <h1 id="dashboard-title">Create your first organization</h1>
                  <p>Keep each business or customer safely separated from the start.</p>
                </div>
              </div>
            ) : null}
            {dashboard && route === 'organization' ? pageHeading : null}
            {route === 'organization' || !dashboard ? (
              <section className="sites-panel" id="organization" aria-label="Organization settings">
                <h2>Your organizations</h2>
                <p>
                  Keep each business or customer’s websites, findings, and evidence in a separate
                  workspace.
                </p>
                {session.organizations.length ? (
                  <label>
                    Switch organization
                    <select
                      aria-label="Switch organization"
                      value={session.activeOrganizationId ?? ''}
                      disabled={pendingAction === 'switch-organization'}
                      onChange={(event) => void switchOrganization(event.target.value)}
                    >
                      <option value="" disabled>
                        Select an organization
                      </option>
                      {session.organizations.map(({ organization, role }) => (
                        <option key={organization.id} value={organization.id}>
                          {organization.name} · {role}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {session.activeOrganizationId && activeRole ? (
                  <TeamPanel
                    key={session.activeOrganizationId}
                    organizationId={session.activeOrganizationId}
                    role={activeRole}
                    currentUserId={session.user.id}
                    request={apiRequest}
                    onMembershipChange={refreshSession}
                  />
                ) : null}
                <form
                  className="organization-create-form"
                  aria-label="Create organization"
                  onSubmit={(event) => void createOrganization(event)}
                >
                  <label>
                    New organization
                    <input
                      name="name"
                      value={organizationName}
                      onChange={(event) => setOrganizationName(event.target.value)}
                      required
                      minLength={2}
                      maxLength={100}
                      placeholder="e.g. Acme Corporation"
                    />
                  </label>
                  <button type="submit" disabled={organizationCreating}>
                    {organizationCreating ? 'Creating organization…' : 'Create organization'}
                  </button>
                </form>
                {dashboard ? (
                  <nav className="settings-links" aria-label="Related account settings">
                    <a href="#billing">Plan &amp; billing</a>
                    <a href="#profile">My profile</a>
                    <a href="#security">Security</a>
                  </nav>
                ) : null}
                {activeRole === 'owner' ? (
                  <details className="danger-zone">
                    <summary>Delete organization data</summary>
                    <p>
                      Permanently removes this organization and its monitoring history. This cannot
                      be undone.
                    </p>
                    <button
                      type="button"
                      className="danger-button"
                      onClick={() => void eraseActiveOrganization()}
                    >
                      Erase organization data
                    </button>
                  </details>
                ) : null}
              </section>
            ) : null}
            {dashboard ? (
              <>
                {route !== 'organization' ? pageHeading : null}
                {route === 'overview' ? <WorkspaceOverview data={dashboard} /> : null}
                {route === 'overview' && !sites.length ? (
                  <section className="getting-started" aria-labelledby="getting-started-title">
                    <div className="getting-started-heading">
                      <div>
                        <p className="eyebrow">A simple four-step start</p>
                        <h2 id="getting-started-title">From website to clear next steps</h2>
                      </div>
                      <span className="getting-started-estimate">Usually takes a few minutes</span>
                    </div>
                    <ol className="guided-steps">
                      <li className="guided-step guided-step-active">
                        <span className="guided-step-number">1</span>
                        <div>
                          <strong>Add your website</strong>
                          <span>Tell us which public website to monitor.</span>
                          <a href="#sites">Add website</a>
                        </div>
                      </li>
                      <li className="guided-step">
                        <span className="guided-step-number">2</span>
                        <div>
                          <strong>Verify ownership</strong>
                          <span>Place one small meta tag on your homepage.</span>
                        </div>
                      </li>
                      <li className="guided-step">
                        <span className="guided-step-number">3</span>
                        <div>
                          <strong>Run a safe scan</strong>
                          <span>We check public, same-origin pages and capture evidence.</span>
                        </div>
                      </li>
                      <li className="guided-step">
                        <span className="guided-step-number">4</span>
                        <div>
                          <strong>Fix what matters</strong>
                          <span>Get plain-language guidance, then rescan to confirm.</span>
                        </div>
                      </li>
                    </ol>
                  </section>
                ) : null}
                {route === 'billing' ? (
                  billing ? (
                    <section
                      className="sites-panel billing-panel"
                      id={route === 'billing' ? 'billing' : undefined}
                      aria-labelledby="billing-title"
                    >
                      <div className="detail-heading">
                        <div>
                          <p className="eyebrow">Billing and usage</p>
                          <h2 id="billing-title">{billing.planName} plan</h2>
                          <p>
                            Billing status: <strong>{billing.status.replaceAll('_', ' ')}</strong>
                            {billing.cancelAtPeriodEnd
                              ? ` · Cancels at the end of the current period (${formatUtcDate(
                                  billing.currentPeriodEnd,
                                )})`
                              : ''}
                          </p>
                        </div>
                        {canManageWorkspace && billing.hasBillingCustomer ? (
                          <button
                            type="button"
                            className="secondary-button"
                            disabled={pendingAction === 'billing-portal'}
                            onClick={() => void openBillingPortal()}
                          >
                            {pendingAction === 'billing-portal'
                              ? 'Opening billing…'
                              : 'Manage billing in Stripe'}
                          </button>
                        ) : null}
                      </div>
                      {['past_due', 'unpaid', 'incomplete', 'incomplete_expired'].includes(
                        billing.status,
                      ) ? (
                        <div className="coverage-warning" role="status">
                          <strong>Billing action is needed</strong>
                          <span>
                            Existing results remain available, but new usage follows Free plan
                            limits until Stripe confirms an active or trialing subscription.
                          </span>
                        </div>
                      ) : null}
                      <dl className="metric-grid" aria-label="Plan usage and server limits">
                        <div>
                          <dt>Active websites</dt>
                          <dd>
                            {billing.usage.sites} / {billing.entitlements.maximumSites}
                          </dd>
                          <div className="metric-meter" aria-hidden="true">
                            <span
                              style={{
                                width: `${Math.min(100, Math.round((billing.usage.sites / Math.max(1, billing.entitlements.maximumSites)) * 100))}%`,
                              }}
                            />
                          </div>
                        </div>
                        <div>
                          <dt>Scans this UTC month</dt>
                          <dd>
                            {billing.usage.scansThisPeriod} /{' '}
                            {billing.entitlements.maximumScansPerPeriod}
                          </dd>
                          <div className="metric-meter" aria-hidden="true">
                            <span
                              style={{
                                width: `${Math.min(100, Math.round((billing.usage.scansThisPeriod / Math.max(1, billing.entitlements.maximumScansPerPeriod)) * 100))}%`,
                              }}
                            />
                          </div>
                        </div>
                        <div>
                          <dt>Maximum pages per scan</dt>
                          <dd>{billing.entitlements.maximumPages}</dd>
                        </div>
                        <div>
                          <dt>Screenshot storage</dt>
                          <dd>
                            {(billing.usage.retainedArtifactBytes / 1_048_576).toFixed(1)} MiB
                            <small>
                              {' '}
                              of{' '}
                              {(
                                billing.entitlements.artifactOrganizationQuotaBytes / 1_048_576
                              ).toFixed(0)}{' '}
                              MiB · retained {billing.entitlements.artifactRetentionDays} days
                            </small>
                          </dd>
                          <div className="metric-meter" aria-hidden="true">
                            <span
                              style={{
                                width: `${Math.min(100, Math.round((billing.usage.retainedArtifactBytes / Math.max(1, billing.entitlements.artifactOrganizationQuotaBytes)) * 100))}%`,
                              }}
                            />
                          </div>
                        </div>
                      </dl>
                      {billing.checkoutAvailable ? (
                        <ul className="plan-actions" aria-label="Available paid plans">
                          {billing.availablePlans.map((plan) => (
                            <li key={plan.key}>
                              <strong>{plan.name}</strong>
                              <span>
                                {plan.entitlements?.maximumSites ?? '—'} websites ·{' '}
                                {plan.entitlements?.maximumScansPerPeriod ?? '—'} scans per UTC
                                month · {plan.entitlements?.maximumPages ?? '—'} pages per scan ·{' '}
                                {plan.entitlements?.artifactRetentionDays ?? '—'}-day evidence
                                retention
                              </span>
                              <button
                                type="button"
                                className="secondary-button"
                                disabled={
                                  !canManageWorkspace ||
                                  billing.plan === plan.key ||
                                  pendingAction === 'billing-checkout'
                                }
                                onClick={() => void startCheckout(plan.key)}
                              >
                                {billing.plan === plan.key
                                  ? `${plan.name} is current`
                                  : `Choose ${plan.name} with Stripe Checkout`}
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className="notice" role="status">
                          <strong>Plan upgrades are not open yet</strong>
                          <p>
                            Your current plan and monitoring data remain available. Contact
                            AccessPulse support if you want help choosing a plan or early access to
                            upgrades.
                          </p>
                          <a className="text-link" href="#support">
                            Contact support
                          </a>
                        </div>
                      )}
                      <p>
                        A Checkout return page never changes entitlements by itself. AccessPulse
                        waits for verified Stripe subscription state. Downgrades do not delete
                        websites, findings, or evidence.
                      </p>
                    </section>
                  ) : (
                    <section
                      className="sites-panel billing-panel"
                      id={route === 'billing' ? 'billing' : undefined}
                    >
                      <div className="empty-state compact-empty">
                        <span className="empty-state-icon" aria-hidden="true">
                          <AppIcon name="billing" />
                        </span>
                        <strong>Billing information is temporarily unavailable</strong>
                        <p>
                          Your workspace data remains available. Refresh the page before changing
                          plans or opening billing management.
                        </p>
                      </div>
                    </section>
                  )
                ) : null}
                {route === 'overview' &&
                (dashboard.scans.recentFailures || dashboard.scans.recentPartial) ? (
                  <div className="coverage-warning" role="status">
                    <strong>Recent coverage needs attention</strong>
                    <span>
                      {dashboard.scans.recentFailures} failed and {dashboard.scans.recentPartial}{' '}
                      partial scans in the last 30 days.
                    </span>
                  </div>
                ) : null}
                {route === 'overview' ? (
                  <section
                    className="sites-panel activity-panel"
                    aria-labelledby="recent-activity-title"
                  >
                    <p className="eyebrow">Activity</p>
                    <h2 id="recent-activity-title">Recent organization scans</h2>
                    {dashboard.recentScans.length ? (
                      <ul className="scan-history">
                        {dashboard.recentScans.map((scan) => (
                          <li key={scan.id}>
                            <span>
                              <strong>{SCAN_STATUS_COPY[scan.status]}</strong>
                              <small>{formatUtcDateTime(scan.createdAt)}</small>
                            </span>
                            <small>
                              {scan.pagesCompleted}/{scan.pagesDiscovered} pages · {scan.newIssues}{' '}
                              new · {scan.regressedIssues} regressed
                            </small>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div className="empty-state compact-empty">
                        <span className="empty-state-icon" aria-hidden="true">
                          <AppIcon name="scans" />
                        </span>
                        <strong>No scans have been requested yet</strong>
                        <p>
                          Add and verify a public website, then run a bounded scan to establish your
                          first monitoring baseline.
                        </p>
                      </div>
                    )}
                  </section>
                ) : null}
                {route === 'sites' ? (
                  <section
                    className="sites-panel website-list-panel"
                    id="sites"
                    aria-labelledby="sites-title"
                  >
                    <div>
                      <p className="eyebrow">Portfolio</p>
                      <h2 id="sites-title">
                        {sites.length === 0
                          ? 'Add your first website'
                          : `${sites.length} ${sites.length === 1 ? 'website' : 'websites'}`}
                      </h2>
                      {canManageWorkspace ? (
                        <form className="site-form" onSubmit={(event) => void createSite(event)}>
                          <label>
                            Website name
                            <input
                              name="name"
                              required
                              minLength={2}
                              maxLength={100}
                              placeholder="e.g. Acme Online Store"
                            />
                          </label>
                          <label>
                            Website URL
                            <input
                              name="url"
                              type="url"
                              required
                              maxLength={2048}
                              placeholder="https://store.yourdomain.com"
                            />
                          </label>
                          <button type="submit" disabled={pendingAction === 'create-site'}>
                            {pendingAction === 'create-site' ? 'Adding website…' : 'Add website'}
                          </button>
                        </form>
                      ) : null}
                    </div>
                    {sites.length === 0 ? (
                      <div className="empty-state compact-empty">
                        <strong>No websites yet</strong>
                        <p>
                          Add a public website to establish ownership, create a monitoring baseline,
                          and begin tracking fixes and regressions.
                        </p>
                        <ol className="onboarding-journey" aria-label="Website monitoring workflow">
                          <li>Add website</li>
                          <li>Verify ownership</li>
                          <li>Run a bounded scan</li>
                          <li>Review findings</li>
                          <li>Fix and rescan</li>
                          <li>Track regressions</li>
                          <li>Complete human review</li>
                        </ol>
                      </div>
                    ) : (
                      <ul className="site-list" aria-label="Organization websites">
                        {sites.map((site) => (
                          <li key={site.id}>
                            <button
                              className={
                                selectedSite?.id === site.id ? 'site-row selected' : 'site-row'
                              }
                              type="button"
                              onClick={() => chooseSite(site)}
                            >
                              <span>
                                <strong>{site.name}</strong>
                                <small>{site.origin}</small>
                                {site.monitoring ? (
                                  <>
                                    <small>
                                      {site.monitoring.openIssues} open ·{' '}
                                      {site.monitoring.regressedIssues} returned
                                    </small>
                                    <small>
                                      {site.monitoring.latestScan
                                        ? `${SCAN_STATUS_COPY[site.monitoring.latestScan.status]} · ${formatUtcDate(site.monitoring.latestScan.createdAt)} · ${site.monitoring.latestScan.newIssues} new in last scan`
                                        : 'Not scanned yet'}
                                    </small>
                                  </>
                                ) : null}
                              </span>
                              <span className="site-row-meta">
                                <StatusBadge
                                  value={site.status === 'active' ? 'verified' : site.status}
                                />
                                <span className="site-row-action">
                                  Open website <span aria-hidden="true">→</span>
                                </span>
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                ) : null}
                {!selectedSite && route === 'scans' ? (
                  <section className="sites-panel scans-panel" aria-labelledby="scans-empty-title">
                    {sites.length === 0 ? (
                      <div className="route-empty-state">
                        <div className="empty-icon-wrap" aria-hidden="true">
                          <AppIcon name="scans" />
                        </div>
                        <p className="eyebrow">Website monitoring</p>
                        <h2 id="scans-empty-title">Automated accessibility scans</h2>
                        <p className="empty-desc">
                          AccessPulse crawls eligible public pages on verified origins, runs
                          selected automated accessibility checks, and tracks comparable findings
                          across deployments.
                        </p>
                        <div className="empty-state-actions">
                          <a className="button-link primary-button" href="#sites">
                            Add website to start scanning
                          </a>
                        </div>
                      </div>
                    ) : (
                      <div className="route-selector-view">
                        <div className="route-selector-header">
                          <h2 id="scans-empty-title">Select a website to view scans</h2>
                          <p>
                            Choose a website from your portfolio to inspect crawl coverage, view
                            live progress, or start a new scan.
                          </p>
                        </div>
                        <ul
                          className="site-list site-select-list"
                          aria-label="Organization websites"
                        >
                          {sites.map((site) => (
                            <li key={site.id} className="site-select-card">
                              <div className="site-select-info">
                                <h3>{site.name}</h3>
                                <small>{site.origin}</small>
                                <StatusBadge
                                  value={site.status === 'active' ? 'verified' : site.status}
                                />
                              </div>
                              <div className="site-select-meta">
                                <small>
                                  {site.monitoring?.latestScan
                                    ? `Last scan: ${formatUtcDate(site.monitoring.latestScan.createdAt)}`
                                    : 'Not scanned yet'}
                                </small>
                                <button
                                  type="button"
                                  className="secondary-button"
                                  onClick={() => chooseSite(site)}
                                >
                                  View scans for {site.name} →
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </section>
                ) : null}
                {!selectedSite && route === 'issues' ? (
                  <section
                    className="sites-panel issues-panel"
                    aria-labelledby="issues-empty-title"
                  >
                    {sites.length === 0 ? (
                      <div className="route-empty-state">
                        <div className="empty-icon-wrap" aria-hidden="true">
                          <AppIcon name="issues" />
                        </div>
                        <p className="eyebrow">Remediation</p>
                        <h2 id="issues-empty-title">Accessibility barrier tracking</h2>
                        <p className="empty-desc">
                          Barriers discovered during scans are classified by severity (Critical,
                          Serious, Moderate, Minor) with stable CSS locators, code snippets, and
                          plain-language engineering fix guidance.
                        </p>
                        <div className="empty-state-actions">
                          <a className="button-link primary-button" href="#sites">
                            Add website to track issues
                          </a>
                        </div>
                      </div>
                    ) : (
                      <div className="route-selector-view">
                        <div className="route-selector-header">
                          <h2 id="issues-empty-title">Select a website to inspect issues</h2>
                          <p>
                            Choose a website to prioritize barriers, review fix guidance, and
                            confirm resolved issues.
                          </p>
                        </div>
                        <ul
                          className="site-list site-select-list"
                          aria-label="Organization websites"
                        >
                          {sites.map((site) => (
                            <li key={site.id} className="site-select-card">
                              <div className="site-select-info">
                                <h3>{site.name}</h3>
                                <small>{site.origin}</small>
                                <StatusBadge
                                  value={site.status === 'active' ? 'verified' : site.status}
                                />
                              </div>
                              <div className="site-select-meta">
                                <span className="open-issues-count">
                                  {site.monitoring?.openIssues ?? 0} open problems
                                </span>
                                <button
                                  type="button"
                                  className="secondary-button"
                                  onClick={() => chooseSite(site)}
                                >
                                  Inspect issues for {site.name} →
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </section>
                ) : null}
                {!selectedSite && route === 'manual-review' ? (
                  <section
                    className="sites-panel manual-review-panel"
                    aria-labelledby="manual-empty-title"
                  >
                    {sites.length === 0 ? (
                      <div className="route-empty-state">
                        <div className="empty-icon-wrap" aria-hidden="true">
                          <AppIcon name="review" />
                        </div>
                        <p className="eyebrow">Human testing</p>
                        <h2 id="manual-empty-title">Human review checklist requires a website</h2>
                        <p className="empty-desc">
                          Automated testing detects only a subset of barriers. Keyboard navigation,
                          visible focus, and dynamic screen reader announcements require
                          knowledgeable human evaluation.
                        </p>
                        <div className="empty-state-actions">
                          <a className="button-link primary-button" href="#sites">
                            Add a website to begin human review
                          </a>
                        </div>
                        <div className="route-feature-cards">
                          <div className="feature-card">
                            <strong>10-point commercial checks</strong>
                            <p>
                              Structured checklists covering keyboard traps, color cues, form
                              labels, and sensory characteristics.
                            </p>
                          </div>
                          <div className="feature-card">
                            <strong>Review audit trail</strong>
                            <p>
                              Record reviewer decisions, pass/fail status, and diagnostic notes with
                              timestamps.
                            </p>
                          </div>
                          <div className="feature-card">
                            <strong>Human review coverage</strong>
                            <p>
                              Guides the checks that automation cannot decide reliably, without
                              presenting the result as certification.
                            </p>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="route-selector-view">
                        <div className="route-selector-header">
                          <h2 id="manual-empty-title">Select a website for human review</h2>
                          <p>
                            Choose a website to work through the guided commercial accessibility
                            review checklist.
                          </p>
                        </div>
                        <ul
                          className="site-list site-select-list"
                          aria-label="Organization websites"
                        >
                          {sites.map((site) => (
                            <li key={site.id} className="site-select-card">
                              <div className="site-select-info">
                                <h3>{site.name}</h3>
                                <small>{site.origin}</small>
                                <StatusBadge
                                  value={site.status === 'active' ? 'verified' : site.status}
                                />
                              </div>
                              <div className="site-select-meta">
                                <button
                                  type="button"
                                  className="secondary-button"
                                  onClick={() => chooseSite(site)}
                                >
                                  Start review for {site.name} →
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </section>
                ) : null}
                {!selectedSite && route === 'evidence' ? (
                  <section
                    className="sites-panel evidence-panel"
                    aria-labelledby="evidence-empty-title"
                  >
                    {sites.length === 0 ? (
                      <div className="route-empty-state">
                        <div className="empty-icon-wrap" aria-hidden="true">
                          <AppIcon name="evidence" />
                        </div>
                        <p className="eyebrow">Private evidence</p>
                        <h2 id="evidence-empty-title">No screenshot evidence available</h2>
                        <p className="empty-desc">
                          Private, retained screenshots are captured during automated scans to give
                          developers visual context for each issue occurrence. Screenshots provide
                          diagnostic evidence; they never replace knowledgeable human evaluation.
                        </p>
                        <div className="empty-state-actions">
                          <a className="button-link primary-button" href="#sites">
                            Add a website to collect scan evidence
                          </a>
                        </div>
                        <div className="route-feature-cards">
                          <div className="feature-card">
                            <strong>Tenant isolation</strong>
                            <p>
                              Screenshots are private and accessible only to authorized members of
                              your organization.
                            </p>
                          </div>
                          <div className="feature-card">
                            <strong>Time-bound retention</strong>
                            <p>
                              Artifacts expire automatically according to your plan quota to keep
                              data safe and bounded.
                            </p>
                          </div>
                          <div className="feature-card">
                            <strong>Occurrence mapping</strong>
                            <p>
                              Each screenshot is tied directly to the scanned page and element
                              locator.
                            </p>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="route-selector-view">
                        <div className="route-selector-header">
                          <h2 id="evidence-empty-title">Select a website to inspect evidence</h2>
                          <p>
                            Choose a website to review private retained screenshot evidence and
                            visual artifacts.
                          </p>
                        </div>
                        <ul
                          className="site-list site-select-list"
                          aria-label="Organization websites"
                        >
                          {sites.map((site) => (
                            <li key={site.id} className="site-select-card">
                              <div className="site-select-info">
                                <h3>{site.name}</h3>
                                <small>{site.origin}</small>
                                <StatusBadge
                                  value={site.status === 'active' ? 'verified' : site.status}
                                />
                              </div>
                              <div className="site-select-meta">
                                <button
                                  type="button"
                                  className="secondary-button"
                                  onClick={() => chooseSite(site)}
                                >
                                  View evidence for {site.name} →
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </section>
                ) : null}
                {!selectedSite && ['site-overview', 'site-settings'].includes(route) ? (
                  <section
                    className="sites-panel website-list-panel"
                    aria-labelledby="site-route-select-title"
                  >
                    <div className="route-selector-header">
                      <h2 id="site-route-select-title">
                        {sites.length === 0 ? 'Add a website to view details' : 'Select a website'}
                      </h2>
                      <p>
                        {sites.length === 0
                          ? 'Add your public website to manage its settings and monitoring lifecycle.'
                          : 'Choose a website from your portfolio to view its overview and settings.'}
                      </p>
                    </div>
                    {sites.length === 0 ? (
                      <div className="empty-state compact-empty">
                        <a className="button-link primary-button" href="#sites">
                          Go to Websites
                        </a>
                      </div>
                    ) : (
                      <ul className="site-list site-select-list" aria-label="Organization websites">
                        {sites.map((site) => (
                          <li key={site.id} className="site-select-card">
                            <div className="site-select-info">
                              <h3>{site.name}</h3>
                              <small>{site.origin}</small>
                              <StatusBadge
                                value={site.status === 'active' ? 'verified' : site.status}
                              />
                            </div>
                            <button
                              type="button"
                              className="secondary-button"
                              onClick={() => chooseSite(site)}
                            >
                              Open {site.name} →
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                ) : null}
                {selectedSite &&
                [
                  'scans',
                  'issues',
                  'manual-review',
                  'evidence',
                  'site-overview',
                  'site-settings',
                ].includes(route) ? (
                  <section className="site-detail" aria-labelledby="site-detail-title">
                    {scansError && ['scans', 'evidence'].includes(route) ? (
                      <div role="alert" className="notice">
                        <p>{scansError}</p>
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => void refreshScans(selectedSite.id, scanPage)}
                        >
                          Retry scan history
                        </button>
                      </div>
                    ) : null}
                    {summaryError && ['site-overview', 'manual-review'].includes(route) ? (
                      <div role="alert" className="notice">
                        <p>{summaryError}</p>
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => void refreshSiteDashboard(selectedSite.id)}
                        >
                          Retry website summary
                        </button>
                      </div>
                    ) : null}
                    <div className="site-hero">
                      <div>
                        <p className="eyebrow">Website workspace</p>
                        <h2 id="site-detail-title">{selectedSite.name}</h2>
                        <a href={selectedSite.origin} target="_blank" rel="noreferrer">
                          {selectedSite.origin}
                        </a>
                      </div>
                      <StatusBadge
                        value={selectedSite.status === 'active' ? 'verified' : selectedSite.status}
                      />
                    </div>
                    {sites.length > 1 ? (
                      <label>
                        Website
                        <select
                          value={selectedSite.id}
                          onChange={(event) => {
                            const site = sites.find(({ id }) => id === event.target.value);
                            if (site) chooseSite(site);
                          }}
                        >
                          {sites.map((site) => (
                            <option key={site.id} value={site.id}>
                              {site.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null}
                    <nav className="section-tabs sticky-tabs" aria-label="Website sections">
                      {(
                        [
                          ['site-overview', 'Overview'],
                          ['scans', 'Scans'],
                          ['issues', 'Issues'],
                          ['manual-review', 'Human Review'],
                          ['evidence', 'Evidence'],
                          ['site-settings', 'Settings'],
                        ] as const
                      ).map(([destination, label]) => (
                        <a
                          key={destination}
                          href={`#${destination}`}
                          aria-current={route === destination ? 'page' : undefined}
                        >
                          {label}
                        </a>
                      ))}
                    </nav>
                    {['site-overview', 'site-settings'].includes(route) ? (
                      <>
                        <div id="site-overview" />
                        <dl>
                          <div>
                            <dt>Canonical origin</dt>
                            <dd>
                              <a href={selectedSite.origin} target="_blank" rel="noreferrer">
                                {selectedSite.origin}
                              </a>
                            </dd>
                          </div>
                          <div>
                            <dt>Verification</dt>
                            <dd>
                              {selectedSite.status === 'active'
                                ? 'Verified'
                                : selectedSite.status.replaceAll('_', ' ')}
                            </dd>
                          </div>
                          <div>
                            <dt>Verification expires</dt>
                            <dd>
                              {selectedSite.verificationExpiresAt
                                ? formatUtcDateTime(selectedSite.verificationExpiresAt)
                                : 'Not currently verified'}
                            </dd>
                          </div>
                          <div>
                            <dt>Created</dt>
                            <dd>{formatUtcDateTime(selectedSite.createdAt)}</dd>
                          </div>
                          <div>
                            <dt>Updated</dt>
                            <dd>{formatUtcDateTime(selectedSite.updatedAt)}</dd>
                          </div>
                        </dl>
                        {siteDashboard ? (
                          <div
                            className="metric-grid compact-metrics"
                            aria-label="Website health summary"
                          >
                            <article>
                              <strong>{siteDashboard.issues.open}</strong>
                              <span>Open automated issues</span>
                            </article>
                            <article
                              className={
                                siteDashboard.issues.regressed ? 'metric-warning' : undefined
                              }
                            >
                              <strong>{siteDashboard.issues.regressed}</strong>
                              <span>Regressions</span>
                            </article>
                            <article>
                              <strong>{siteDashboard.issues.fixed}</strong>
                              <span>Recently tracked as fixed</span>
                            </article>
                            <article>
                              <strong>
                                {siteDashboard.manualReview.reviewed}/
                                {siteDashboard.manualReview.total}
                              </strong>
                              <span>Manual checks reviewed</span>
                            </article>
                          </div>
                        ) : null}
                        {selectedSite.status === 'active' && route === 'site-overview' ? (
                          <div className="site-quick-actions" aria-label="Website quick actions">
                            <a href="#scans" className="primary-button button-link">
                              Run scan
                            </a>
                            <a href="#issues" className="secondary-button button-link">
                              {siteDashboard
                                ? `View problems (${siteDashboard.issues.open})`
                                : 'View problems'}
                            </a>
                            <a href="#manual-review" className="secondary-button button-link">
                              {siteDashboard
                                ? `Human review (${siteDashboard.manualReview.reviewed}/${siteDashboard.manualReview.total})`
                                : 'Human review'}
                            </a>
                          </div>
                        ) : null}
                        {canManageWorkspace && route === 'site-settings' ? (
                          <form
                            className="inline-form"
                            key={selectedSite.id}
                            onSubmit={(event) => void updateSite(event)}
                          >
                            <label>
                              Display name
                              <input
                                key={selectedSite.id}
                                name="name"
                                defaultValue={selectedSite.name}
                                required
                                minLength={2}
                                maxLength={100}
                                placeholder="e.g. Acme Online Store"
                              />
                            </label>
                            <button
                              type="submit"
                              className="secondary-button"
                              disabled={pendingAction === 'update-site'}
                            >
                              {pendingAction === 'update-site' ? 'Saving…' : 'Save name'}
                            </button>
                          </form>
                        ) : null}
                        {canManageWorkspace &&
                        (selectedSite.status !== 'active' || route === 'site-settings') ? (
                          <div className="verification-box">
                            <div className="section-heading-icon">
                              <span>
                                <AppIcon name="shield" />
                              </span>
                              <div>
                                <p className="eyebrow">Step 2 · Verify ownership</p>
                                <h3>Connect this website to AccessPulse</h3>
                              </div>
                            </div>
                            <p>
                              Verification protects your results and proves that this is a website
                              you are allowed to monitor. We use one small meta tag and never ask
                              for your hosting password.
                            </p>
                            <ol className="verification-steps">
                              <li>
                                <span>1</span>Request verification
                              </li>
                              <li>
                                <span>2</span>Add the meta tag
                              </li>
                              <li>
                                <span>3</span>Check verification
                              </li>
                              <li>
                                <span>4</span>Start monitoring
                              </li>
                            </ol>
                            <div className="button-row">
                              <button
                                type="button"
                                disabled={pendingAction === 'request-verification'}
                                onClick={() => void requestVerification()}
                              >
                                {pendingAction === 'request-verification'
                                  ? 'Creating challenge…'
                                  : challenge
                                    ? 'Create a new verification tag'
                                    : 'Get verification tag'}
                              </button>
                              <button
                                type="button"
                                className="secondary-button"
                                disabled={pendingAction === 'check-verification'}
                                onClick={() => void checkVerification()}
                              >
                                {pendingAction === 'check-verification'
                                  ? 'Checking…'
                                  : 'Check that it is live'}
                              </button>
                            </div>
                            {challenge ? (
                              <div className="meta-instructions">
                                <p>
                                  Add this tag inside your homepage’s <code>&lt;head&gt;</code>.
                                  Then return here and choose “Check that it is live”. It expires on{' '}
                                  {formatUtcDateTime(challenge.expiresAt)}:
                                </p>
                                <code>{challenge.metaTag}</code>
                                <button
                                  type="button"
                                  className="secondary-button"
                                  onClick={() => void copyVerificationTag()}
                                >
                                  {copyConfirmed ? 'Copied' : 'Copy meta tag'}
                                </button>
                              </div>
                            ) : null}
                            {verificationMessage ? (
                              <p className="success-message" role="status">
                                {verificationMessage}
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                        {selectedSite.status === 'active' && route !== 'site-settings' ? (
                          <a className="button-link" href="#scans">
                            Scan this website
                          </a>
                        ) : null}
                      </>
                    ) : null}
                    {route === 'scans' ? (
                      <div
                        className="scan-box scan-history-panel"
                        id="scans"
                        aria-labelledby="scan-history-title"
                      >
                        <div className="panel-header-action">
                          <div>
                            <h3 id="scan-history-title">Bounded same-origin automated scans</h3>
                            <p>
                              Each scan checks a limited set of eligible public pages on the
                              verified origin. Automated testing detects only a subset of
                              accessibility issues. Human evaluation is required for a complete
                              assessment.
                            </p>
                          </div>
                          <button
                            type="button"
                            className="primary-button"
                            disabled={
                              !canManageWorkspace ||
                              selectedSite.status !== 'active' ||
                              scanRequesting ||
                              activeScan
                            }
                            onClick={() => void runScan()}
                          >
                            {scanRequesting
                              ? 'Starting scan…'
                              : activeScan
                                ? 'Scan in progress'
                                : 'Scan this website'}
                          </button>
                        </div>
                        {selectedSite.status !== 'active' ? (
                          <p className="form-error" role="status">
                            Current ownership verification is required before scans can be queued.
                          </p>
                        ) : null}
                        {activeScan ? (
                          <div className="scan-live-tracker" role="status" aria-live="polite">
                            <div className="scan-live-pulse" aria-hidden="true" />
                            <div>
                              <strong>Automated crawl and analysis in progress</strong>
                              <p>
                                {scans[0]
                                  ? scanProgressCopy(scans[0])
                                  : 'Testing public pages on verified origin…'}
                              </p>
                            </div>
                          </div>
                        ) : null}
                        {scans.length === 0 ? (
                          <div className="empty-state compact-empty scan-empty">
                            <span className="empty-state-icon" aria-hidden="true">
                              <AppIcon name="scans" />
                            </span>
                            <strong>No scan history yet</strong>
                            <p>
                              Once ownership is verified, run a bounded scan to create a reliable
                              monitoring baseline.
                            </p>
                          </div>
                        ) : (
                          <ul className="scan-history">
                            {scans.map((scan) => (
                              <li key={scan.id}>
                                <span>
                                  <strong className={`status status-${scan.status}`}>
                                    {SCAN_STATUS_COPY[scan.status]}
                                  </strong>
                                  <small>{formatUtcDateTime(scan.createdAt)}</small>
                                </span>
                                <span className="scan-progress-copy">{scanProgressCopy(scan)}</span>
                                {scanFailureCopy(scan.errorCode) ? (
                                  <span className="scan-failure-copy">
                                    {scanFailureCopy(scan.errorCode)}
                                  </span>
                                ) : null}
                                <small>
                                  {scan.pagesCompleted}/{scan.pagesDiscovered} pages completed ·{' '}
                                  {scan._count.occurrences} automated issue occurrence
                                  {scan._count.occurrences === 1 ? '' : 's'} · coverage{' '}
                                  {scan.coverageComplete ? 'complete' : 'partial'}
                                </small>
                                <small>
                                  {scan.newIssues} new · {scan.fixedIssues} fixed ·{' '}
                                  {scan.regressedIssues} regressed
                                </small>
                                {scanFailureCopy(scan.partialReason) ? (
                                  <span className="scan-failure-copy">
                                    {scanFailureCopy(scan.partialReason)}
                                  </span>
                                ) : null}
                                <button
                                  type="button"
                                  className="secondary-button"
                                  onClick={() => void viewScan(scan.id)}
                                >
                                  View scan details
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                        {scanTotal > 20 ? (
                          <div className="pagination" aria-label="Scan history pagination">
                            <button
                              type="button"
                              className="secondary-button"
                              disabled={scanPage === 1}
                              onClick={() => setScanPage((page) => Math.max(1, page - 1))}
                            >
                              Previous scans
                            </button>
                            <span>
                              Page {scanPage} of {Math.ceil(scanTotal / 20)}
                            </span>
                            <button
                              type="button"
                              className="secondary-button"
                              disabled={scanPage >= Math.ceil(scanTotal / 20)}
                              onClick={() => setScanPage((page) => page + 1)}
                            >
                              Next scans
                            </button>
                          </div>
                        ) : null}
                        {latestScanDetail?.pages?.some((page) => page.occurrences?.length) ? (
                          <div className="issue-summary">
                            <h4>Latest automated findings</h4>
                            <ul>
                              {latestScanDetail.pages.flatMap((page) =>
                                (page.occurrences ?? []).map((occurrence) => (
                                  <li key={occurrence.id}>
                                    <strong>{issueGuidance(occurrence.issue).title}</strong>
                                    <small>
                                      {occurrence.impact} impact · {page.normalizedRoute}
                                    </small>
                                    <details>
                                      <summary>Technical details</summary>
                                      <code>{occurrence.issue.axeRuleId}</code>
                                      <span>{occurrence.issue.title}</span>
                                    </details>
                                  </li>
                                )),
                              )}
                            </ul>
                          </div>
                        ) : latestScanDetail?.status === 'completed' ? (
                          <p>No axe-core violations were detected on the completed crawl pages.</p>
                        ) : null}
                        {latestScanDetail ? (
                          <section className="detail-panel" aria-labelledby="scan-detail-title">
                            <h4 id="scan-detail-title">Selected scan detail</h4>
                            <p>
                              <span className={`status status-${latestScanDetail.status}`}>
                                {SCAN_STATUS_COPY[latestScanDetail.status]}
                              </span>{' '}
                              {latestScanDetail.pagesCompleted}/{latestScanDetail.pagesDiscovered}{' '}
                              pages completed; {latestScanDetail.pagesFailed} failed. Coverage is{' '}
                              {latestScanDetail.coverageComplete ? 'complete' : 'partial'}.
                            </p>
                            {latestScanDetail.partialReason || latestScanDetail.errorCode ? (
                              <p className="coverage-warning">
                                {scanFailureCopy(
                                  latestScanDetail.partialReason ?? latestScanDetail.errorCode,
                                )}
                              </p>
                            ) : null}
                            <ul className="page-list">
                              {(latestScanDetail.pages ?? []).map((page) => (
                                <li key={page.id}>
                                  <code>{page.finalUrl}</code>
                                  <span>
                                    {page.outcome}; {page.issueCount} automated findings
                                  </span>
                                  {page.artifacts?.[0] ? (
                                    <button
                                      type="button"
                                      className="secondary-button"
                                      onClick={() => void openScreenshot(page.artifacts![0]!.id)}
                                    >
                                      Open screenshot evidence for {page.normalizedRoute}
                                    </button>
                                  ) : null}
                                </li>
                              ))}
                            </ul>
                            {(latestScanDetail._count?.occurrences ?? 0) === 0 ? (
                              <p>
                                0 automated issues were found in this scan. This does not prove the
                                website is accessible; knowledgeable human evaluation remains
                                required.
                              </p>
                            ) : null}
                          </section>
                        ) : null}
                      </div>
                    ) : null}
                    {route === 'evidence' ? (
                      <section
                        className="scan-box evidence-panel"
                        id={route === 'evidence' ? 'evidence' : undefined}
                        aria-labelledby="evidence-title"
                      >
                        <ClientReportPanel
                          key={`${session.activeOrganizationId}:${selectedSite.id}`}
                          organizationId={session.activeOrganizationId!}
                          organizationName={dashboard.organization.name}
                          site={selectedSite}
                          scans={scans}
                          request={apiRequest}
                        />
                        <div>
                          <div>
                            <p className="eyebrow">Reproducible context</p>
                            <h3 id="evidence-title">Screenshot evidence</h3>
                            <p>
                              Private, retained screenshots support investigation but never replace
                              the text evidence or knowledgeable human review.
                            </p>
                          </div>
                          <span
                            className="evidence-count"
                            aria-label={`${evidencePages.length} pages with evidence`}
                          >
                            {evidencePages.length} {evidencePages.length === 1 ? 'page' : 'pages'}
                          </span>
                        </div>
                        {evidencePages.length ? (
                          <ul className="evidence-gallery" aria-label="Latest screenshot evidence">
                            {evidencePages.map((page) =>
                              (page.artifacts ?? []).map((artifact) => (
                                <li key={artifact.id}>
                                  <span className="evidence-preview" aria-hidden="true">
                                    <AppIcon name="evidence" />
                                  </span>
                                  <div>
                                    <strong>{page.normalizedRoute}</strong>
                                    <small>
                                      {Math.max(1, Math.round(artifact.byteSize / 1024))} KiB ·
                                      captured {formatUtcDateTime(artifact.createdAt)} · retained
                                      until {formatUtcDateTime(artifact.retentionUntil)}
                                    </small>
                                  </div>
                                  <button
                                    type="button"
                                    className="secondary-button"
                                    onClick={() => void openScreenshot(artifact.id)}
                                  >
                                    Open screenshot evidence
                                  </button>
                                </li>
                              )),
                            )}
                          </ul>
                        ) : (
                          <div className="empty-state compact-empty evidence-empty">
                            <span className="empty-state-icon" aria-hidden="true">
                              <AppIcon name="evidence" />
                            </span>
                            <strong>No screenshot evidence available</strong>
                            <p>
                              Evidence appears here after an eligible public page is scanned and its
                              bounded screenshot is retained successfully.
                            </p>
                          </div>
                        )}
                      </section>
                    ) : null}
                    {route === 'issues' ? (
                      <div
                        className="scan-box issues-panel"
                        id="issues"
                        aria-labelledby="issues-title"
                      >
                        <div>
                          <h3 id="issues-title">Automated findings</h3>
                          <p>
                            Generated by axe-core and bounded automated scanning. Status describes
                            the AccessPulse workflow, not accessibility compliance.
                          </p>
                        </div>
                        {!selectedIssue ? (
                          <>
                            <div
                              className="impact-filter-bar"
                              role="group"
                              aria-label="Filter by impact severity"
                            >
                              <button
                                type="button"
                                className={`impact-pill ${issueImpactFilter === '' ? 'active' : ''}`}
                                aria-pressed={issueImpactFilter === ''}
                                onClick={() => {
                                  setIssuePage(1);
                                  setIssueImpactFilter('');
                                }}
                              >
                                All severities
                              </button>
                              <button
                                type="button"
                                className={`impact-pill impact-pill-critical ${issueImpactFilter === 'critical' ? 'active' : ''}`}
                                aria-pressed={issueImpactFilter === 'critical'}
                                onClick={() => {
                                  setIssuePage(1);
                                  setIssueImpactFilter(
                                    issueImpactFilter === 'critical' ? '' : 'critical',
                                  );
                                }}
                              >
                                <span className="pill-dot" aria-hidden="true" />
                                <span>Critical</span>
                              </button>
                              <button
                                type="button"
                                className={`impact-pill impact-pill-serious ${issueImpactFilter === 'serious' ? 'active' : ''}`}
                                aria-pressed={issueImpactFilter === 'serious'}
                                onClick={() => {
                                  setIssuePage(1);
                                  setIssueImpactFilter(
                                    issueImpactFilter === 'serious' ? '' : 'serious',
                                  );
                                }}
                              >
                                <span className="pill-dot" aria-hidden="true" />
                                <span>Serious</span>
                              </button>
                              <button
                                type="button"
                                className={`impact-pill impact-pill-moderate ${issueImpactFilter === 'moderate' ? 'active' : ''}`}
                                aria-pressed={issueImpactFilter === 'moderate'}
                                onClick={() => {
                                  setIssuePage(1);
                                  setIssueImpactFilter(
                                    issueImpactFilter === 'moderate' ? '' : 'moderate',
                                  );
                                }}
                              >
                                <span className="pill-dot" aria-hidden="true" />
                                <span>Moderate</span>
                              </button>
                              <button
                                type="button"
                                className={`impact-pill impact-pill-minor ${issueImpactFilter === 'minor' ? 'active' : ''}`}
                                aria-pressed={issueImpactFilter === 'minor'}
                                onClick={() => {
                                  setIssuePage(1);
                                  setIssueImpactFilter(
                                    issueImpactFilter === 'minor' ? '' : 'minor',
                                  );
                                }}
                              >
                                <span className="pill-dot" aria-hidden="true" />
                                <span>Minor</span>
                              </button>
                            </div>
                            <form
                              className="filter-form"
                              role="search"
                              onSubmit={(event) => event.preventDefault()}
                            >
                              <label>
                                Search issues
                                <input
                                  type="search"
                                  value={issueSearch}
                                  onChange={(event) => {
                                    setIssuePage(1);
                                    setIssueSearch(event.target.value);
                                  }}
                                  maxLength={200}
                                  placeholder="Search problems or affected pages…"
                                />
                              </label>
                              <label>
                                Status
                                <select
                                  value={issueStatusFilter}
                                  onChange={(event) => {
                                    setIssuePage(1);
                                    setIssueStatusFilter(event.target.value);
                                  }}
                                >
                                  <option value="">All statuses</option>
                                  <option value="open">Open</option>
                                  <option value="regressed">Regressed</option>
                                  <option value="fixed">Fixed</option>
                                  <option value="ignored">Ignored</option>
                                  <option value="needs_manual_review">Needs manual review</option>
                                </select>
                              </label>
                              <label>
                                Impact
                                <select
                                  value={issueImpactFilter}
                                  onChange={(event) => {
                                    setIssuePage(1);
                                    setIssueImpactFilter(event.target.value);
                                  }}
                                >
                                  <option value="">All impacts</option>
                                  <option value="critical">Critical</option>
                                  <option value="serious">Serious</option>
                                  <option value="moderate">Moderate</option>
                                  <option value="minor">Minor</option>
                                  <option value="needs_review">Needs review</option>
                                </select>
                              </label>
                              <details className="advanced-filters">
                                <summary>Advanced filters</summary>
                                <div className="advanced-filters-grid">
                                  <label>
                                    Technical rule ID
                                    <input
                                      value={issueRuleFilter}
                                      maxLength={100}
                                      onChange={(event) => {
                                        setIssuePage(1);
                                        setIssueRuleFilter(event.target.value);
                                      }}
                                      placeholder="e.g. image-alt"
                                    />
                                  </label>
                                  <label>
                                    Affected route
                                    <input
                                      value={issueRouteFilter}
                                      maxLength={2048}
                                      onChange={(event) => {
                                        setIssuePage(1);
                                        setIssueRouteFilter(event.target.value);
                                      }}
                                      placeholder="e.g. /products"
                                    />
                                  </label>
                                  <label>
                                    Sort by
                                    <select
                                      value={issueSort}
                                      onChange={(event) => {
                                        setIssuePage(1);
                                        setIssueSort(event.target.value);
                                      }}
                                    >
                                      <option value="lastSeen">Last seen</option>
                                      <option value="firstSeen">First seen</option>
                                      <option value="impact">Impact</option>
                                      <option value="status">Status</option>
                                      <option value="route">Route</option>
                                      <option value="rule">Rule</option>
                                    </select>
                                  </label>
                                  <label>
                                    Direction
                                    <select
                                      value={issueDirection}
                                      onChange={(event) => {
                                        setIssuePage(1);
                                        setIssueDirection(event.target.value);
                                      }}
                                    >
                                      <option value="desc">Descending</option>
                                      <option value="asc">Ascending</option>
                                    </select>
                                  </label>
                                </div>
                              </details>
                            </form>
                            {issuesError ? (
                              <div role="alert" className="notice">
                                <p>{issuesError}</p>
                                <button
                                  type="button"
                                  className="secondary-button"
                                  onClick={() =>
                                    void refreshIssues(
                                      selectedSite.id,
                                      issuePage,
                                      issueStatusFilter,
                                      issueImpactFilter,
                                      issueRuleFilter,
                                      issueRouteFilter,
                                      issueSearch,
                                      issueSort,
                                      issueDirection,
                                    )
                                  }
                                >
                                  Retry loading issues
                                </button>
                              </div>
                            ) : (
                              <p role="status">
                                {issuesLoading
                                  ? 'Loading issues…'
                                  : `Showing ${issues.length} of ${issueTotal} automated issues on page ${issuePage}.`}
                              </p>
                            )}
                            {issuesLoading || issuesError ? null : issues.length === 0 ? (
                              <div className="empty-state compact-empty issue-empty">
                                <span className="empty-state-icon" aria-hidden="true">
                                  <AppIcon name="issues" />
                                </span>
                                <strong>No automated issues match these filters</strong>
                                <p>
                                  Adjust the filters or run another scan. Automated testing covers
                                  only a subset of accessibility barriers.
                                </p>
                              </div>
                            ) : (
                              <ul className="scan-history issue-card-list">
                                {issues.map((issue) => (
                                  <li key={issue.id} className="issue-card guided-step-content">
                                    <div className="issue-card-main">
                                      <strong className="guided-step-header">
                                        {issueGuidance(issue).title}
                                      </strong>
                                      <small className="impact-counts">
                                        {issue.impact} impact · {issue.normalizedRoute}
                                      </small>
                                      <span className="what-is-wrong">
                                        <strong>What is wrong</strong>{' '}
                                        {issueGuidance(issue).problem}
                                      </span>
                                      <span className="how-to-fix">
                                        <strong>How to fix</strong> {issueGuidance(issue).steps[0]}
                                      </span>
                                      <small className="issue-status-meta">
                                        <StatusBadge value={issue.status} /> ·{' '}
                                        {issue._count?.occurrences ?? 0} recorded occurrence
                                        {(issue._count?.occurrences ?? 0) === 1 ? '' : 's'}
                                      </small>
                                    </div>
                                    <div className="issue-card-actions">
                                      <button
                                        type="button"
                                        className="secondary-button"
                                        onClick={() => void viewIssue(issue.id)}
                                      >
                                        View problem and fix
                                      </button>
                                      <details className="technical-details">
                                        <summary>Technical details</summary>
                                        <code>{issue.axeRuleId}</code>
                                        <span>
                                          First seen {formatUtcDateTime(issue.firstSeenAt)} · last
                                          seen {formatUtcDateTime(issue.lastSeenAt)}
                                        </span>
                                      </details>
                                      {canManageWorkspace ? (
                                        <button
                                          type="button"
                                          className="secondary-button ignore-button"
                                          onClick={() => void changeIssueStatus(issue)}
                                        >
                                          {issue.status === 'ignored' ? 'Unignore' : 'Ignore'}
                                        </button>
                                      ) : null}
                                    </div>
                                  </li>
                                ))}
                              </ul>
                            )}
                            {!issuesLoading && !issuesError && issueTotal > 25 ? (
                              <div className="pagination" aria-label="Issue pagination">
                                <button
                                  type="button"
                                  className="secondary-button"
                                  disabled={issuePage === 1}
                                  onClick={() => setIssuePage((page) => Math.max(1, page - 1))}
                                >
                                  Previous issues
                                </button>
                                <span>
                                  Page {issuePage} of {Math.ceil(issueTotal / 25)}
                                </span>
                                <button
                                  type="button"
                                  className="secondary-button"
                                  disabled={issuePage >= Math.ceil(issueTotal / 25)}
                                  onClick={() => setIssuePage((page) => page + 1)}
                                >
                                  Next issues
                                </button>
                              </div>
                            ) : null}
                          </>
                        ) : null}
                        {selectedIssue ? (
                          <section className="detail-panel" aria-labelledby="issue-detail-title">
                            <div className="detail-heading">
                              <div>
                                <p className="eyebrow">Automated issue detail</p>
                                <h4 id="issue-detail-title">
                                  {issueGuidance(selectedIssue).title}
                                </h4>
                                <StatusBadge value={selectedIssue.impact} />{' '}
                                <StatusBadge value={selectedIssue.status} />
                              </div>
                              <button
                                type="button"
                                className="secondary-button"
                                onClick={() => {
                                  issueDetailRequestRef.current += 1;
                                  setSelectedIssue(null);
                                }}
                              >
                                Back to issues
                              </button>
                            </div>
                            <div className="remediation-grid">
                              <section>
                                <h5>What is wrong</h5>
                                <p>{issueGuidance(selectedIssue).problem}</p>
                              </section>
                              <section>
                                <h5>Why it matters</h5>
                                <p>{issueGuidance(selectedIssue).consequence}</p>
                              </section>
                              <section>
                                <h5>Where it occurs</h5>
                                <p>
                                  <code>{selectedIssue.normalizedRoute}</code> ·{' '}
                                  {selectedIssue._count?.occurrences ??
                                    selectedIssue.occurrences?.length ??
                                    0}{' '}
                                  recorded occurrence
                                  {(selectedIssue._count?.occurrences ??
                                    selectedIssue.occurrences?.length ??
                                    0) === 1
                                    ? ''
                                    : 's'}
                                  .
                                </p>
                              </section>
                              <section>
                                <h5>How to fix</h5>
                                <ol>
                                  {issueGuidance(selectedIssue).steps.map((step) => (
                                    <li key={step}>{step}</li>
                                  ))}
                                </ol>
                                {safeHttpUrl(selectedIssue.helpUrl) ? (
                                  <a
                                    href={safeHttpUrl(selectedIssue.helpUrl)!}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    Read implementation guidance
                                  </a>
                                ) : null}
                              </section>
                            </div>
                            <section className="issue-evidence-summary">
                              <h5>Screenshot / visual evidence</h5>
                              <p>
                                Evidence is tied to the affected page and remains private to your
                                workspace.
                              </p>
                              {selectedIssue.occurrences?.some(
                                (occurrence) => occurrence.scannedPage.artifacts?.length,
                              ) ? (
                                <ul className="evidence-list">
                                  {selectedIssue.occurrences.flatMap((occurrence) =>
                                    (occurrence.scannedPage.artifacts ?? []).map((artifact) => (
                                      <li key={`${occurrence.id}-${artifact.id}`}>
                                        <span>
                                          {occurrence.scannedPage.normalizedRoute} · captured{' '}
                                          {formatUtcDateTime(occurrence.createdAt)}
                                        </span>
                                        <button
                                          type="button"
                                          className="secondary-button"
                                          onClick={() => void openScreenshot(artifact.id)}
                                        >
                                          Open screenshot evidence for{' '}
                                          {occurrence.scannedPage.normalizedRoute}
                                        </button>
                                      </li>
                                    )),
                                  )}
                                </ul>
                              ) : (
                                <p>No screenshot was retained for this occurrence.</p>
                              )}
                            </section>
                            <details className="technical-details issue-technical-details">
                              <summary>Technical details</summary>
                              <dl>
                                <div>
                                  <dt>Rule</dt>
                                  <dd>{selectedIssue.axeRuleId}</dd>
                                </div>
                                <div>
                                  <dt>Status</dt>
                                  <dd>{selectedIssue.status.replaceAll('_', ' ')}</dd>
                                </div>
                                <div>
                                  <dt>Impact</dt>
                                  <dd>{selectedIssue.impact}</dd>
                                </div>
                                <div>
                                  <dt>Route</dt>
                                  <dd>
                                    <code>{selectedIssue.normalizedRoute}</code>
                                  </dd>
                                </div>
                                <div>
                                  <dt>First seen</dt>
                                  <dd>{formatUtcDateTime(selectedIssue.firstSeenAt)}</dd>
                                </div>
                                <div>
                                  <dt>Last seen</dt>
                                  <dd>{formatUtcDateTime(selectedIssue.lastSeenAt)}</dd>
                                </div>
                                {selectedIssue.fixedAt ? (
                                  <div>
                                    <dt>Fixed</dt>
                                    <dd>{formatUtcDateTime(selectedIssue.fixedAt)}</dd>
                                  </div>
                                ) : null}
                                {selectedIssue.regressedAt ? (
                                  <div>
                                    <dt>Regressed</dt>
                                    <dd>{formatUtcDateTime(selectedIssue.regressedAt)}</dd>
                                  </div>
                                ) : null}
                                {selectedIssue.ignoredAt ? (
                                  <div>
                                    <dt>Ignored</dt>
                                    <dd>{formatUtcDateTime(selectedIssue.ignoredAt)}</dd>
                                  </div>
                                ) : null}
                              </dl>
                              <p>
                                <strong>Axe tags:</strong>{' '}
                                {(selectedIssue.axeTags ?? []).join(', ') || 'None recorded'}
                              </p>
                              <h5>Occurrence history</h5>
                              <ul className="evidence-list">
                                {(selectedIssue.occurrences ?? []).map((occurrence) => (
                                  <li key={occurrence.id}>
                                    <strong>{occurrence.scannedPage.normalizedRoute}</strong>
                                    <span>{formatUtcDateTime(occurrence.createdAt)}</span>
                                    <p>{occurrence.summary}</p>
                                    <code>{occurrence.htmlSnippet}</code>
                                    <small>
                                      Stable locator: <code>{occurrence.stableLocator}</code>
                                    </small>
                                  </li>
                                ))}
                              </ul>
                            </details>
                          </section>
                        ) : null}
                      </div>
                    ) : null}
                    {route === 'manual-review' ? (
                      <div
                        className="scan-box manual-review-panel"
                        id={route === 'manual-review' ? 'manual-review' : undefined}
                        aria-labelledby="manual-review-title"
                      >
                        <div>
                          <p className="eyebrow">Human workflow</p>
                          <h3 id="manual-review-title">Human review checklist</h3>
                          <p>
                            These checks require knowledgeable human evaluation and are never marked
                            pass or fail by axe-core. Completing them does not create a compliance
                            certificate.
                          </p>
                        </div>
                        {manualChecks ? (
                          <>
                            <div className="manual-review-summary" aria-live="polite">
                              <div>
                                <strong>
                                  {manualChecks.reviewed} of {manualChecks.total} checks reviewed
                                </strong>
                                <span>
                                  {manualChecks.total - manualChecks.reviewed} remaining · checklist
                                  version {manualChecks.checklistVersion}
                                </span>
                              </div>
                              <StatusBadge
                                value={
                                  manualChecks.reviewed === manualChecks.total
                                    ? 'reviewed'
                                    : 'in progress'
                                }
                              />
                            </div>
                            <div className="progress-track" aria-hidden="true">
                              <span
                                style={{
                                  width: `${manualChecks.total ? (manualChecks.reviewed / manualChecks.total) * 100 : 0}%`,
                                }}
                              />
                            </div>
                            <div className="manual-review-groups">
                              {manualCheckGroups.map(([category, checks], index) => (
                                <details className="manual-group" key={category} open={index === 0}>
                                  <summary>
                                    <span>
                                      <strong>{humanizeCategory(category)}</strong>
                                      <small>
                                        {checks.length} {checks.length === 1 ? 'check' : 'checks'}
                                      </small>
                                    </span>
                                    <StatusBadge
                                      value={
                                        checks.every((check) => check.status !== 'not_started')
                                          ? 'reviewed'
                                          : 'pending'
                                      }
                                    />
                                  </summary>
                                  <ul className="manual-check-list">
                                    {checks.map((check) => (
                                      <li key={check.id}>
                                        <div>
                                          <h4>{check.title}</h4>
                                          <p>{check.guidance}</p>
                                        </div>
                                        <form
                                          key={`${check.id}:${check.reviewedAt ?? 'pending'}:${check.status}`}
                                          onSubmit={(event) =>
                                            void updateManualCheck(event, check.id)
                                          }
                                        >
                                          <label>
                                            Review state
                                            <select name="status" defaultValue={check.status}>
                                              <option value="not_started">Not reviewed</option>
                                              <option value="pass">Pass</option>
                                              <option value="fail">Needs attention</option>
                                              <option value="needs_review">
                                                Further review needed
                                              </option>
                                              <option value="not_applicable">Not applicable</option>
                                            </select>
                                          </label>
                                          <label>
                                            Reviewer notes (optional)
                                            <textarea
                                              name="notes"
                                              maxLength={2000}
                                              rows={3}
                                              defaultValue={check.notes ?? ''}
                                              placeholder="Record testing observations, keyboard traps, or assistive technology behavior…"
                                            />
                                          </label>
                                          <button
                                            type="submit"
                                            disabled={pendingAction === `manual-check:${check.id}`}
                                          >
                                            {pendingAction === `manual-check:${check.id}`
                                              ? 'Saving…'
                                              : 'Save human review'}
                                          </button>
                                          {check.reviewedAt ? (
                                            <small>
                                              Reviewed {formatUtcDateTime(check.reviewedAt)} by{' '}
                                              {check.assignee?.displayName ?? 'a team member'}
                                            </small>
                                          ) : null}
                                        </form>
                                      </li>
                                    ))}
                                  </ul>
                                </details>
                              ))}
                            </div>
                          </>
                        ) : (
                          <div className="empty-state compact-empty manual-empty">
                            <span className="empty-state-icon" aria-hidden="true">
                              <AppIcon name="review" />
                            </span>
                            <strong>No human review has been loaded yet</strong>
                            <p>
                              Select a website to load its human-review checklist. Automated
                              findings never complete these checks for you.
                            </p>
                          </div>
                        )}
                      </div>
                    ) : null}
                    {route === 'site-settings' ? (
                      canManageWorkspace ? (
                        <section className="danger-zone" id="site-settings">
                          <div>
                            <p className="eyebrow">Website settings</p>
                            <h3>Archive this website</h3>
                            <p>
                              Stop future monitoring while retaining existing scan history and
                              evidence.
                            </p>
                          </div>
                          <button
                            type="button"
                            className="danger-button"
                            onClick={() => void archiveSite()}
                          >
                            Archive website
                          </button>
                        </section>
                      ) : (
                        <section className="danger-zone" id="site-settings">
                          <div>
                            <p className="eyebrow">Website settings</p>
                            <h3>Website management</h3>
                            <p>
                              Archiving and lifecycle settings for this website are available to
                              organization owners and administrators.
                            </p>
                          </div>
                        </section>
                      )
                    ) : null}
                  </section>
                ) : null}
              </>
            ) : null}
          </section>
        </div>
      </div>
      <ConfirmationDialog
        intent={confirmationIntent}
        busy={confirmationBusy}
        onCancel={() => setConfirmationIntent(null)}
        onConfirm={(confirmation) => void confirmPendingAction(confirmation)}
      />
    </main>
  );
}
