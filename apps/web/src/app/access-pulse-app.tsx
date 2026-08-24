'use client';

import { PRODUCT_DISCLAIMER } from '@accesspulse/shared';
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

interface OrganizationSummary {
  role: 'owner' | 'admin' | 'member';
  organization: { id: string; name: string; slug: string };
}

interface SessionPayload {
  user: { id: string; email: string; displayName: string | null };
  activeOrganizationId: string | null;
  organizations: OrganizationSummary[];
}

interface DashboardPayload {
  id: string;
  name: string;
  slug: string;
  _count: { memberships: number; sites: number; scans: number };
}

interface ProblemDetails {
  detail?: string;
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
  pages: Array<{
    id: string;
    finalUrl: string;
    title: string | null;
    outcome: 'completed' | 'failed';
    issueCount: number;
    failureCode: string | null;
    completedAt: string | null;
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
}

interface IssueListPayload {
  items: IssuePayload[];
  total: number;
}

function formText(form: FormData, field: string): string {
  const value = form.get(field);
  return typeof value === 'string' ? value : '';
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body) headers.set('Content-Type', 'application/json');
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    credentials: 'include',
    headers,
  });
  if (!response.ok) {
    const problem = (await response.json().catch(() => ({}))) as ProblemDetails;
    throw new Error(problem.detail ?? 'The request could not be completed.');
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export function AccessPulseApp() {
  const [session, setSession] = useState<SessionPayload | null>(null);
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [sites, setSites] = useState<SitePayload[]>([]);
  const [selectedSite, setSelectedSite] = useState<SitePayload | null>(null);
  const [challenge, setChallenge] = useState<VerificationChallenge | null>(null);
  const [verificationMessage, setVerificationMessage] = useState<string | null>(null);
  const [scans, setScans] = useState<ScanPayload[]>([]);
  const [latestScanDetail, setLatestScanDetail] = useState<ScanPayload | null>(null);
  const [issues, setIssues] = useState<IssuePayload[]>([]);
  const [scanRequesting, setScanRequesting] = useState(false);
  const scanIdempotencyKey = useRef<string | null>(null);
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadWorkspace = useCallback(async (payload: SessionPayload) => {
    setSession(payload);
    if (!payload.activeOrganizationId) {
      setDashboard(null);
      setSites([]);
      setSelectedSite(null);
      setScans([]);
      return;
    }
    const [nextDashboard, sites] = await Promise.all([
      apiRequest<DashboardPayload>(`/v1/organizations/${payload.activeOrganizationId}`),
      apiRequest<SitePayload[]>('/v1/sites'),
    ]);
    setDashboard(nextDashboard);
    setSites(sites);
    setSelectedSite((current) => sites.find(({ id }) => id === current?.id) ?? null);
  }, []);

  const refreshSession = useCallback(async () => {
    const payload = await apiRequest<SessionPayload>('/v1/auth/session');
    await loadWorkspace(payload);
  }, [loadWorkspace]);

  useEffect(() => {
    void refreshSession()
      .catch(() => setSession(null))
      .finally(() => setLoading(false));
  }, [refreshSession]);

  const refreshScans = useCallback(async (siteId: string) => {
    const history = await apiRequest<ScanPayload[]>(`/v1/sites/${siteId}/scans`);
    setScans(history);
    const latest = history[0];
    if (
      latest &&
      (latest.status === 'completed' || latest.status === 'partial' || latest.status === 'failed')
    ) {
      setLatestScanDetail(await apiRequest<ScanPayload>(`/v1/scans/${latest.id}`));
    } else {
      setLatestScanDetail(null);
    }
  }, []);

  const refreshIssues = useCallback(async (siteId: string) => {
    const payload = await apiRequest<IssueListPayload>(`/v1/sites/${siteId}/issues?limit=100`);
    setIssues(payload.items);
  }, []);

  useEffect(() => {
    if (!selectedSite) {
      setScans([]);
      setLatestScanDetail(null);
      setIssues([]);
      return;
    }
    void refreshScans(selectedSite.id).catch(() => setScans([]));
    void refreshIssues(selectedSite.id).catch(() => setIssues([]));
    const interval = window.setInterval(() => {
      void refreshScans(selectedSite.id).catch(() => undefined);
    }, 2_000);
    return () => window.clearInterval(interval);
  }, [refreshIssues, refreshScans, selectedSite]);

  async function submitAuthentication(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    const form = new FormData(event.currentTarget);
    const payload = {
      email: formText(form, 'email'),
      password: formText(form, 'password'),
      ...(mode === 'signup' ? { displayName: formText(form, 'displayName') } : {}),
    };
    try {
      await apiRequest(`/v1/auth/${mode === 'signup' ? 'signup' : 'login'}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      await refreshSession();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Authentication failed.');
    }
  }

  async function changeIssueStatus(issue: IssuePayload): Promise<void> {
    if (!selectedSite) return;
    setError(null);
    try {
      await apiRequest(`/v1/issues/${issue.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action: issue.status === 'ignored' ? 'unignore' : 'ignore' }),
      });
      await refreshIssues(selectedSite.id);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Issue update failed.');
    }
  }

  async function createOrganization(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    const form = new FormData(event.currentTarget);
    try {
      await apiRequest('/v1/organizations', {
        method: 'POST',
        body: JSON.stringify({ name: formText(form, 'name') }),
      });
      event.currentTarget.reset();
      await refreshSession();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Organization creation failed.');
    }
  }

  async function switchOrganization(organizationId: string): Promise<void> {
    setError(null);
    try {
      await apiRequest('/v1/auth/active-organization', {
        method: 'POST',
        body: JSON.stringify({ organizationId }),
      });
      setChallenge(null);
      setVerificationMessage(null);
      setScans([]);
      await refreshSession();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Workspace switching failed.');
    }
  }

  async function signOut(): Promise<void> {
    await apiRequest('/v1/auth/logout', { method: 'POST' }).catch(() => undefined);
    setSession(null);
    setDashboard(null);
    setSites([]);
    setSelectedSite(null);
    setScans([]);
  }

  async function createSite(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    const element = event.currentTarget;
    const form = new FormData(element);
    try {
      const site = await apiRequest<SitePayload>('/v1/sites', {
        method: 'POST',
        body: JSON.stringify({ name: formText(form, 'name'), url: formText(form, 'url') }),
      });
      element.reset();
      setSelectedSite(site);
      setChallenge(null);
      setVerificationMessage('Site created. Request a verification challenge when ready.');
      await refreshSession();
      setSelectedSite(site);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Site creation failed.');
    }
  }

  async function updateSite(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!selectedSite) return;
    setError(null);
    const form = new FormData(event.currentTarget);
    try {
      const site = await apiRequest<SitePayload>(`/v1/sites/${selectedSite.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: formText(form, 'name') }),
      });
      setSelectedSite(site);
      await refreshSession();
      setSelectedSite(site);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Site update failed.');
    }
  }

  async function requestVerification(): Promise<void> {
    if (!selectedSite) return;
    setError(null);
    setVerificationMessage(null);
    try {
      const next = await apiRequest<VerificationChallenge>(
        `/v1/sites/${selectedSite.id}/verification`,
        { method: 'POST' },
      );
      setChallenge(next);
      setVerificationMessage('New challenge created. Add this exact meta tag to the home page.');
      await refreshSession();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Challenge creation failed.');
    }
  }

  async function checkVerification(): Promise<void> {
    if (!selectedSite) return;
    setError(null);
    setVerificationMessage(null);
    try {
      await apiRequest(`/v1/sites/${selectedSite.id}/verification/check`, { method: 'POST' });
      setVerificationMessage('Ownership verified. AccessPulse will request reverification later.');
      await refreshSession();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Verification check failed.');
      await refreshSession().catch(() => undefined);
    }
  }

  async function archiveSite(): Promise<void> {
    if (!selectedSite) return;
    setError(null);
    try {
      await apiRequest(`/v1/sites/${selectedSite.id}`, { method: 'DELETE' });
      setSelectedSite(null);
      setChallenge(null);
      setVerificationMessage(null);
      await refreshSession();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Site archival failed.');
    }
  }

  async function runScan(): Promise<void> {
    if (!selectedSite || selectedSite.status !== 'active' || scanRequesting) return;
    setError(null);
    setScanRequesting(true);
    scanIdempotencyKey.current ??= crypto.randomUUID();
    try {
      await apiRequest<ScanPayload>(`/v1/sites/${selectedSite.id}/scans`, {
        method: 'POST',
        headers: { 'Idempotency-Key': scanIdempotencyKey.current },
        body: JSON.stringify({}),
      });
      scanIdempotencyKey.current = null;
      await refreshScans(selectedSite.id);
      await refreshIssues(selectedSite.id);
      await refreshSession();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Scan request failed.');
      await refreshScans(selectedSite.id).catch(() => undefined);
    } finally {
      setScanRequesting(false);
    }
  }

  if (loading) {
    return (
      <main className="centered-message">
        <div>
          <strong>Loading AccessPulse…</strong>
          <p>{PRODUCT_DISCLAIMER}</p>
        </div>
      </main>
    );
  }

  if (!session) {
    return (
      <main className="auth-layout">
        <section className="auth-intro" aria-labelledby="accesspulse-title">
          <a className="brand" href="#accesspulse-title">
            <span aria-hidden="true">AP</span> AccessPulse
          </a>
          <p className="eyebrow">Accessibility monitoring, with evidence</p>
          <h1 id="accesspulse-title">Track issues. Verify fixes. Keep humans in the loop.</h1>
          <div className="notice" role="note">
            <strong>Automation has limits</strong>
            <p>{PRODUCT_DISCLAIMER}</p>
          </div>
        </section>
        <section className="auth-card" aria-labelledby="auth-title">
          <p className="eyebrow">{mode === 'signup' ? 'Create your account' : 'Welcome back'}</p>
          <h2 id="auth-title">{mode === 'signup' ? 'Start with AccessPulse' : 'Sign in'}</h2>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          <form onSubmit={(event) => void submitAuthentication(event)}>
            {mode === 'signup' ? (
              <label>
                Name
                <input name="displayName" autoComplete="name" required maxLength={80} />
              </label>
            ) : null}
            <label>
              Email
              <input name="email" type="email" autoComplete="email" required maxLength={254} />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                required
                minLength={12}
                maxLength={128}
              />
            </label>
            <button type="submit">{mode === 'signup' ? 'Create account' : 'Sign in'}</button>
          </form>
          <button
            className="text-button"
            type="button"
            onClick={() => setMode(mode === 'signup' ? 'signin' : 'signup')}
          >
            {mode === 'signup'
              ? 'Already have an account? Sign in'
              : 'New to AccessPulse? Create an account'}
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <header className="app-header">
        <a className="brand" href="#workspace">
          <span aria-hidden="true">AP</span> AccessPulse
        </a>
        <div className="user-menu">
          <span>{session.user.displayName ?? session.user.email}</span>
          <button className="secondary-button" type="button" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </header>
      <div className="workspace-layout" id="workspace">
        <aside>
          <label htmlFor="organization-selector">Organization</label>
          <select
            id="organization-selector"
            value={session.activeOrganizationId ?? ''}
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
          <form className="compact-form" onSubmit={(event) => void createOrganization(event)}>
            <label>
              New organization
              <input
                name="name"
                required
                minLength={2}
                maxLength={100}
                placeholder="Agency or business name"
              />
            </label>
            <button type="submit">Create organization</button>
          </form>
          <div className="sidebar-disclaimer">
            <strong>Assessment reminder</strong>
            <p>{PRODUCT_DISCLAIMER}</p>
          </div>
        </aside>
        <section className="dashboard" aria-labelledby="dashboard-title">
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          {dashboard ? (
            <>
              <p className="eyebrow">Organization dashboard</p>
              <h1 id="dashboard-title">{dashboard.name}</h1>
              <div className="metric-grid" aria-label="Organization summary">
                <article>
                  <strong>{dashboard._count.memberships}</strong>
                  <span>Members</span>
                </article>
                <article>
                  <strong>{dashboard._count.sites}</strong>
                  <span>Sites</span>
                </article>
                <article>
                  <strong>{dashboard._count.scans}</strong>
                  <span>Scans</span>
                </article>
              </div>
              <section className="sites-panel" aria-labelledby="sites-title">
                <div>
                  <p className="eyebrow">Sites</p>
                  <h2 id="sites-title">
                    {sites.length === 0 ? 'Add your first site' : `${sites.length} sites`}
                  </h2>
                  <form className="site-form" onSubmit={(event) => void createSite(event)}>
                    <label>
                      Site name
                      <input
                        name="name"
                        required
                        minLength={2}
                        maxLength={100}
                        placeholder="Storefront"
                      />
                    </label>
                    <label>
                      Website URL
                      <input
                        name="url"
                        type="url"
                        required
                        maxLength={2048}
                        placeholder="https://example.com"
                      />
                    </label>
                    <button type="submit">Add site</button>
                  </form>
                </div>
                {sites.length === 0 ? (
                  <div className="empty-state compact-empty">
                    <strong>No sites yet</strong>
                    <p>
                      Add a public HTTP or HTTPS website. Private and local network destinations are
                      rejected.
                    </p>
                  </div>
                ) : (
                  <ul className="site-list" aria-label="Organization sites">
                    {sites.map((site) => (
                      <li key={site.id}>
                        <button
                          className={
                            selectedSite?.id === site.id ? 'site-row selected' : 'site-row'
                          }
                          type="button"
                          onClick={() => {
                            setSelectedSite(site);
                            setChallenge(null);
                            setVerificationMessage(null);
                            setScans([]);
                            scanIdempotencyKey.current = null;
                          }}
                        >
                          <span>
                            <strong>{site.name}</strong>
                            <small>{site.origin}</small>
                          </span>
                          <span className={`status status-${site.status}`}>
                            {site.status.replace('_', ' ')}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              {selectedSite ? (
                <section className="site-detail" aria-labelledby="site-detail-title">
                  <p className="eyebrow">Site detail</p>
                  <h2 id="site-detail-title">{selectedSite.name}</h2>
                  <dl>
                    <div>
                      <dt>Canonical origin</dt>
                      <dd>
                        <a href={selectedSite.origin}>{selectedSite.origin}</a>
                      </dd>
                    </div>
                    <div>
                      <dt>Verification</dt>
                      <dd>{selectedSite.status.replace('_', ' ')}</dd>
                    </div>
                    <div>
                      <dt>Created</dt>
                      <dd>{new Date(selectedSite.createdAt).toLocaleString()}</dd>
                    </div>
                    <div>
                      <dt>Updated</dt>
                      <dd>{new Date(selectedSite.updatedAt).toLocaleString()}</dd>
                    </div>
                  </dl>
                  <form className="inline-form" onSubmit={(event) => void updateSite(event)}>
                    <label>
                      Display name
                      <input
                        name="name"
                        defaultValue={selectedSite.name}
                        required
                        minLength={2}
                        maxLength={100}
                      />
                    </label>
                    <button type="submit" className="secondary-button">
                      Save name
                    </button>
                  </form>
                  <div className="verification-box">
                    <h3>HTML meta-tag verification</h3>
                    <p>
                      Requesting a new challenge rotates any pending token. The raw token is shown
                      only once.
                    </p>
                    <div className="button-row">
                      <button type="button" onClick={() => void requestVerification()}>
                        Request verification
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => void checkVerification()}
                      >
                        Check verification
                      </button>
                    </div>
                    {challenge ? (
                      <div className="meta-instructions">
                        <p>
                          Add this tag inside the public home page’s <code>&lt;head&gt;</code>{' '}
                          before {new Date(challenge.expiresAt).toLocaleString()}:
                        </p>
                        <code>{challenge.metaTag}</code>
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => void navigator.clipboard.writeText(challenge.metaTag)}
                        >
                          Copy meta tag
                        </button>
                      </div>
                    ) : null}
                    {verificationMessage ? (
                      <p className="success-message" role="status">
                        {verificationMessage}
                      </p>
                    ) : null}
                  </div>
                  <div className="scan-box" aria-labelledby="scan-history-title">
                    <div>
                      <h3 id="scan-history-title">Bounded same-origin automated scans</h3>
                      <p>
                        Each scan checks a limited set of eligible public pages on the verified
                        origin. Automated testing detects only a subset of accessibility issues.
                        Human evaluation is required for a complete assessment.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={selectedSite.status !== 'active' || scanRequesting}
                      onClick={() => void runScan()}
                    >
                      {scanRequesting ? 'Requesting…' : 'Run scan'}
                    </button>
                    {selectedSite.status !== 'active' ? (
                      <p className="form-error" role="status">
                        Current ownership verification is required before scans can be queued.
                      </p>
                    ) : null}
                    {scans.length === 0 ? (
                      <p>No crawl scan history yet.</p>
                    ) : (
                      <ul className="scan-history">
                        {scans.map((scan) => (
                          <li key={scan.id}>
                            <span>
                              <strong className={`status status-${scan.status}`}>
                                {scan.status}
                              </strong>
                              <small>{new Date(scan.createdAt).toLocaleString()}</small>
                            </span>
                            {scan.errorCode ? <code>{scan.errorCode}</code> : null}
                            <small>
                              {scan.pagesCompleted}/{scan.pagesDiscovered} pages completed ·{' '}
                              {scan._count.occurrences} automated issue occurrence
                              {scan._count.occurrences === 1 ? '' : 's'} · coverage{' '}
                              {scan.coverageComplete ? 'complete' : 'partial'}
                            </small>
                            {scan.partialReason ? <code>{scan.partialReason}</code> : null}
                          </li>
                        ))}
                      </ul>
                    )}
                    {latestScanDetail?.pages.some((page) => page.occurrences?.length) ? (
                      <div className="issue-summary">
                        <h4>Latest automated findings</h4>
                        <ul>
                          {latestScanDetail.pages.flatMap((page) =>
                            (page.occurrences ?? []).map((occurrence) => (
                              <li key={occurrence.id}>
                                <strong>{occurrence.issue.axeRuleId}</strong>
                                <span>{occurrence.issue.title}</span>
                                <small>
                                  {occurrence.impact} · {page.finalUrl}
                                </small>
                              </li>
                            )),
                          )}
                        </ul>
                      </div>
                    ) : latestScanDetail?.status === 'completed' ? (
                      <p>No axe-core violations were detected on the completed crawl pages.</p>
                    ) : null}
                  </div>
                  <div className="scan-box" aria-labelledby="issues-title">
                    <div>
                      <h3 id="issues-title">Automated issue lifecycle</h3>
                      <p>
                        Issue status describes automated observations, not accessibility compliance.
                      </p>
                    </div>
                    {issues.length === 0 ? (
                      <p>No tracked automated issues yet.</p>
                    ) : (
                      <ul className="scan-history">
                        {issues.map((issue) => (
                          <li key={issue.id}>
                            <span>
                              <strong>{issue.axeRuleId}</strong>
                              <small>
                                {issue.normalizedRoute} · {issue.impact} · {issue.status}
                              </small>
                              <small>
                                First {new Date(issue.firstSeenAt).toLocaleString()} · last{' '}
                                {new Date(issue.lastSeenAt).toLocaleString()}
                              </small>
                            </span>
                            <button
                              type="button"
                              className="secondary-button"
                              onClick={() => void changeIssueStatus(issue)}
                            >
                              {issue.status === 'ignored' ? 'Unignore' : 'Ignore'}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <button
                    type="button"
                    className="danger-button"
                    onClick={() => void archiveSite()}
                  >
                    Archive site
                  </button>
                </section>
              ) : null}
            </>
          ) : (
            <div className="empty-state">
              <p className="eyebrow">Your workspace</p>
              <h1 id="dashboard-title">Create your first organization</h1>
              <p>
                Organizations separate customers, memberships, sites, scan history, and evidence.
              </p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
