import { createElement } from 'react';
import { act, create, type ReactTestRenderer, type ReactTestInstance } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AccessPulseApp } from './access-pulse-app';
import { workspaceRoutes } from './use-hash-route';

const organization = { id: 'org-navigation', name: 'Navigation workspace', slug: 'navigation' };
const site = {
  id: 'site-navigation',
  name: 'Navigation site',
  origin: 'https://fixture.test',
  normalizedOrigin: 'https://fixture.test',
  status: 'active',
  verifiedAt: '2026-09-01T00:00:00Z',
  verificationExpiresAt: '2027-09-01T00:00:00Z',
  createdAt: '2026-09-01T00:00:00Z',
  updatedAt: '2026-09-01T00:00:00Z',
};
const issue = {
  id: 'issue-image',
  axeRuleId: 'image-alt',
  title: 'Images must have alternate text',
  impact: 'critical',
  normalizedRoute: '/',
  status: 'open',
  firstSeenAt: '2026-09-01T00:00:00Z',
  lastSeenAt: '2026-09-01T00:00:00Z',
  _count: { occurrences: 1 },
  occurrences: [
    {
      id: 'occurrence-image',
      createdAt: '2026-09-01T00:00:00Z',
      summary: 'Missing alternative',
      htmlSnippet: '<img onerror="alert(1)">',
      stableLocator: '#hero',
      scannedPage: { normalizedRoute: '/', artifacts: [{ id: 'artifact-image' }] },
    },
  ],
};

// Model browser fragment navigation and history without changing application handlers.
function browserAt(initial: string) {
  const events = new EventTarget();
  const entries = [initial];
  let index = 0;
  const location = {
    search: '',
    get hash() {
      return entries[index]!;
    },
    set hash(value: string) {
      const next = value.startsWith('#') ? value : `#${value}`;
      if (next === entries[index]) return;
      entries.splice(index + 1);
      entries.push(next);
      index += 1;
      events.dispatchEvent(new Event('hashchange'));
    },
  };
  const travel = (offset: number) => {
    index = Math.max(0, Math.min(entries.length - 1, index + offset));
    events.dispatchEvent(new Event('popstate'));
    events.dispatchEvent(new Event('hashchange'));
  };
  return {
    location,
    history: { back: () => travel(-1), forward: () => travel(1) },
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    setInterval,
    clearInterval,
  };
}

let renderer: ReactTestRenderer | undefined;
afterEach(() => {
  if (renderer) act(() => renderer!.unmount());
  renderer = undefined;
  vi.unstubAllGlobals();
});

async function renderAt(
  hash: string,
  withIssue = false,
  intercept?: (
    url: URL,
    init?: RequestInit,
  ) => Response | Promise<Response | undefined> | undefined,
) {
  const browser = browserAt(hash);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('window', browser);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      await Promise.resolve();
      const url = new URL(input);
      const overridden = await intercept?.(url, init);
      if (overridden) return overridden;
      const path = url.pathname;
      let body: unknown;
      if (path === '/v1/auth/session')
        body = {
          user: {
            id: 'user-navigation',
            email: 'navigation@example.test',
            displayName: 'Navigator',
          },
          activeOrganizationId: organization.id,
          organizations: [{ organization, role: 'owner' }],
        };
      else if (path === '/v1/dashboard')
        body = {
          organization,
          sites: { active: 1, verified: 1, unverified: 0 },
          scans: { active: 0, recentFailures: 0, recentPartial: 0 },
          issues: { open: 0, fixed: 0, ignored: 0, regressed: 0 },
          sitesWithRegressions: 0,
          recentScans: [],
        };
      else if (path === '/v1/sites') body = [site];
      else if (path.endsWith('/memberships')) body = [];
      else if (path === '/v1/issues/issue-image') body = issue;
      else if (path === '/v1/artifacts/artifact-image/access')
        body = { accessUrl: 'https://evidence.example.test/private.png' };
      else if (path.endsWith('/issues'))
        body = { items: withIssue ? [issue] : [], total: withIssue ? 1 : 0 };
      else if (path.endsWith('/scans')) body = { items: [], total: 0 };
      else if (path.endsWith('/manual-checks'))
        body = { checks: [], total: 0, reviewed: 0, checklistVersion: 1 };
      else if (path.endsWith('/dashboard'))
        body = {
          issues: { open: 0, fixed: 0, regressed: 0 },
          manualReview: { reviewed: 0, total: 0 },
        };
      else if (path === '/v1/profile/sessions') body = [];
      else if (path === '/v1/profile') body = null;
      else if (path === '/v1/billing') return new Response('{}', { status: 503 });
      else throw new Error(`Unexpected request: ${path}`);
      return new Response(JSON.stringify(body), {
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  await act(async () => {
    renderer = create(createElement(AccessPulseApp));
    await Promise.resolve();
  });
  return browser;
}

function expectWorkspace(route: keyof typeof workspaceRoutes) {
  if (route !== 'billing' && route !== 'organization') {
    const current = renderer!.root
      .findByProps({ 'aria-label': 'Primary navigation' })
      .findAllByProps({ href: `#${route}` })
      .filter((link) => link.props['aria-current'] === 'page');
    expect(current).toHaveLength(1);
  }
  expect(renderer!.root.findByProps({ id: 'dashboard-title' }).children).toEqual([
    route === 'overview' ? organization.name : workspaceRoutes[route],
  ]);
  expect(renderer!.root.findAllByProps({ 'aria-label': 'Workspace priorities' })).toHaveLength(
    route === 'overview' ? 1 : 0,
  );
  expect(renderer!.root.findAllByProps({ id: 'billing' })).toHaveLength(
    route === 'billing' ? 1 : 0,
  );
}

async function clickButton(button: ReactTestInstance) {
  const handler = button.props.onClick as () => void;
  await act(async () => {
    handler();
    for (let attempt = 0; attempt < 12; attempt += 1) await Promise.resolve();
  });
}

describe('workspace hash navigation', () => {
  it('refreshes issue lifecycle state when returning from a completed scan', async () => {
    let issueStatus = 'open';
    const browser = await renderAt('#sites', true, (url) => {
      if (url.pathname.endsWith('/issues'))
        return Response.json({ items: [{ ...issue, status: issueStatus }], total: 1 });
      return undefined;
    });
    await clickButton(
      renderer!.root.findByProps({ 'aria-label': 'Organization websites' }).findByType('button'),
    );
    await act(async () => {
      browser.location.hash = '#issues';
      await Promise.resolve();
    });
    expect(renderer!.root.findAllByProps({ className: 'status status-open' })).toHaveLength(1);
    await act(async () => {
      browser.location.hash = '#scans';
      await Promise.resolve();
    });
    issueStatus = 'fixed';
    await act(async () => {
      browser.location.hash = '#issues';
      await Promise.resolve();
    });
    expect(renderer!.root.findAllByProps({ className: 'status status-fixed' })).toHaveLength(1);
  });

  it('ignores late search responses and keeps the newest filter result', async () => {
    const pending = new Map<string, (response: Response) => void>();
    const browser = await renderAt('#sites', true, (url) => {
      const search = url.searchParams.get('search');
      if (url.pathname.endsWith('/issues') && search)
        return new Promise<Response>((resolve) => pending.set(search, resolve));
      return undefined;
    });
    await clickButton(
      renderer!.root.findByProps({ 'aria-label': 'Organization websites' }).findByType('button'),
    );
    await act(async () => {
      browser.location.hash = '#issues';
      await Promise.resolve();
    });
    const search = () => renderer!.root.findByProps({ type: 'search' });
    await act(async () => {
      (search().props.onChange as (event: { target: { value: string } }) => void)({
        target: { value: 'old' },
      });
      await Promise.resolve();
    });
    await act(async () => {
      (search().props.onChange as (event: { target: { value: string } }) => void)({
        target: { value: 'new' },
      });
      await Promise.resolve();
    });
    await act(async () => {
      pending.get('new')!(
        Response.json({ items: [{ ...issue, normalizedRoute: '/new' }], total: 1 }),
      );
      await Promise.resolve();
    });
    await act(async () => {
      pending.get('old')!(
        Response.json({ items: [{ ...issue, normalizedRoute: '/old' }], total: 1 }),
      );
      await Promise.resolve();
    });
    const rendered = JSON.stringify(renderer!.toJSON());
    expect(rendered).toContain('/new');
    expect(rendered).not.toContain('/old');
  });

  it('shows request failure with a working retry instead of an empty issues claim', async () => {
    let fail = true;
    const browser = await renderAt('#sites', true, (url) => {
      if (url.pathname.endsWith('/issues') && fail) return Response.json({}, { status: 503 });
      return undefined;
    });
    await clickButton(
      renderer!.root.findByProps({ 'aria-label': 'Organization websites' }).findByType('button'),
    );
    await act(async () => {
      browser.location.hash = '#issues';
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(renderer!.root.findAllByProps({ role: 'alert' })).toHaveLength(1);
    expect(JSON.stringify(renderer!.toJSON())).not.toContain('No automated issues match');
    fail = false;
    await clickButton(
      renderer!.root
        .findAllByType('button')
        .find((button) => button.children[0] === 'Retry loading issues')!,
    );
    expect(renderer!.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
    expect(
      renderer!.root.findAllByProps({ className: 'issue-card guided-step-content' }),
    ).toHaveLength(1);
  });

  it('does not claim sign-out succeeded when the server could not revoke the session', async () => {
    await renderAt('#overview', false, (url) => {
      if (url.pathname === '/v1/auth/logout') return Response.json({}, { status: 503 });
      return undefined;
    });
    await clickButton(renderer!.root.findByProps({ 'aria-label': 'Open account menu' }));
    await clickButton(
      renderer!.root
        .findByProps({ 'aria-label': 'Account menu' })
        .findAllByType('button')
        .find((button) => button.children[0] === 'Sign out')!,
    );
    expectWorkspace('overview');
    expect(JSON.stringify(renderer!.root.findByProps({ role: 'alert' }).children)).toContain(
      'Sign-out could not be confirmed',
    );
  });

  it('clears the previous website summary immediately while another website is loading', async () => {
    const second = { ...site, id: 'site-second', name: 'Second website' };
    let finishSummary!: (response: Response) => void;
    await renderAt('#sites', false, (url) => {
      if (url.pathname === '/v1/sites') return Response.json([site, second]);
      if (url.pathname === `/v1/sites/${second.id}/dashboard`)
        return new Promise<Response>((resolve) => {
          finishSummary = resolve;
        });
      if (url.pathname === `/v1/sites/${site.id}/dashboard`)
        return Response.json({
          issues: { open: 97, fixed: 0, regressed: 0 },
          manualReview: { reviewed: 0, total: 0 },
        });
      return undefined;
    });
    await clickButton(
      renderer!.root
        .findByProps({ 'aria-label': 'Organization websites' })
        .findAllByType('button')[0]!,
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(
      renderer!.root
        .findByProps({ 'aria-label': 'Website health summary' })
        .findAllByType('strong')[0]!.children,
    ).toEqual(['97']);
    await act(async () => {
      const selector = renderer!.root
        .findAllByType('select')
        .find((select) => select.props.value === site.id)!;
      (selector.props.onChange as (event: { target: { value: string } }) => void)({
        target: { value: second.id },
      });
      await Promise.resolve();
    });
    expect(renderer!.root.findAllByProps({ 'aria-label': 'Website health summary' })).toHaveLength(
      0,
    );
    await act(async () => {
      finishSummary(
        Response.json({
          issues: { open: 2, fixed: 0, regressed: 0 },
          manualReview: { reviewed: 0, total: 0 },
        }),
      );
      await Promise.resolve();
    });
    expect(
      renderer!.root
        .findByProps({ 'aria-label': 'Website health summary' })
        .findAllByType('strong')[0]!.children,
    ).toEqual(['2']);
  });

  it('lets the newly selected website load scan history while the previous request is slow', async () => {
    const second = { ...site, id: 'site-second', name: 'Second website' };
    let finishOld!: (response: Response) => void;
    let secondRequested = false;
    await renderAt('#sites', false, (url) => {
      if (url.pathname === '/v1/sites') return Response.json([site, second]);
      if (url.pathname === `/v1/sites/${site.id}/scans`)
        return new Promise<Response>((resolve) => {
          finishOld = resolve;
        });
      if (url.pathname === `/v1/sites/${second.id}/scans`) secondRequested = true;
      return undefined;
    });
    await clickButton(
      renderer!.root
        .findByProps({ 'aria-label': 'Organization websites' })
        .findAllByType('button')[0]!,
    );
    await act(async () => {
      const selector = renderer!.root
        .findAllByType('select')
        .find((select) => select.props.value === site.id)!;
      (selector.props.onChange as (event: { target: { value: string } }) => void)({
        target: { value: second.id },
      });
      await Promise.resolve();
    });
    expect(secondRequested).toBe(true);
    await act(async () => {
      finishOld(Response.json({ items: [], total: 99 }));
      await Promise.resolve();
    });
    expect(JSON.stringify(renderer!.toJSON())).not.toContain('Page 1 of 5');
  });

  it('shows a practical fix and opens evidence without expanding technical details', async () => {
    const browser = await renderAt('#sites', true);
    const popup = { opener: {}, location: { replace: vi.fn() }, close: vi.fn() };
    const open = vi.fn(() => popup);
    Object.assign(browser, { open });
    await clickButton(
      renderer!.root.findByProps({ 'aria-label': 'Organization websites' }).findByType('button'),
    );
    await act(async () => {
      browser.location.hash = '#issues';
      await Promise.resolve();
    });
    await clickButton(
      renderer!.root
        .findAllByType('button')
        .find((button) => button.children[0] === 'View problem and fix')!,
    );
    const detail = renderer!.root.findByProps({ 'aria-labelledby': 'issue-detail-title' });
    expect(detail.findByType('h4').children).toEqual(['An image needs a text alternative']);
    expect(detail.findAllByType('ol')[0]!.findAllByType('li')).toHaveLength(3);
    const technical = detail.findByType('details');
    expect(technical.props.open).toBeUndefined();
    expect(technical.findAllByType('button')).toHaveLength(0);
    expect(
      technical
        .findAllByType('code')
        .some((code) => code.children.includes(issue.occurrences[0]!.htmlSnippet)),
    ).toBe(true);
    const screenshot = detail
      .findAllByType('button')
      .find((button) =>
        button.children.some(
          (child) => typeof child === 'string' && child.startsWith('Open screenshot evidence for'),
        ),
      )!;
    await clickButton(screenshot);
    expect(open).toHaveBeenCalledWith('about:blank', '_blank');
    expect(popup.opener).toBeNull();
    expect(popup.location.replace).toHaveBeenCalledWith(
      'https://evidence.example.test/private.png',
    );
    expect(popup.close).not.toHaveBeenCalled();
    expect(renderer!.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
  });
  it.each(Object.keys(workspaceRoutes) as (keyof typeof workspaceRoutes)[])(
    'opens #%s on initial load and reload',
    async (route) => {
      const browser = await renderAt(`#${route}`);
      expectWorkspace(route);
      act(() => renderer!.unmount());
      renderer = undefined;
      await renderAt(browser.location.hash);
      expectWorkspace(route);
    },
  );

  it('follows sidebar links and browser back/forward with matching content and selection', async () => {
    const browser = await renderAt('#overview');
    for (const route of Object.keys(workspaceRoutes) as (keyof typeof workspaceRoutes)[]) {
      if (route === 'billing' || route === 'organization') {
        await clickButton(renderer!.root.findByProps({ 'aria-label': 'Open account menu' }));
      }
      const navigationLabel =
        route === 'billing' || route === 'organization' ? 'Account menu' : 'Primary navigation';
      const link = renderer!.root
        .findByProps({ 'aria-label': navigationLabel })
        .findByProps({ href: `#${route}` });
      act(() => {
        browser.location.hash = link.props.href;
      });
      expect(browser.location.hash).toBe(`#${route}`);
      expectWorkspace(route);
    }
    act(() => browser.history.back());
    expectWorkspace('billing');
    act(() => browser.history.back());
    expectWorkspace('evidence');
    act(() => browser.history.forward());
    expectWorkspace('billing');
  });

  it.each(['scans', 'issues', 'manual-review', 'evidence'] as const)(
    'opens the selected website’s %s without leaking other sections',
    async (route) => {
      const browser = await renderAt('#sites');
      const list = renderer!.root.findByProps({ 'aria-label': 'Organization websites' });
      await clickButton(list.findByType('button'));
      await act(async () => {
        browser.location.hash = `#${route}`;
        await Promise.resolve();
      });
      expectWorkspace(route);
      expect(renderer!.root.findAllByProps({ id: route })).toHaveLength(1);
      for (const other of ['scans', 'issues', 'manual-review', 'evidence']) {
        if (other !== route) expect(renderer!.root.findAllByProps({ id: other })).toHaveLength(0);
      }
      const panels = {
        scans: 'scan-history-title',
        issues: 'issues-title',
        'manual-review': 'manual-review-title',
        evidence: 'evidence-title',
      };
      for (const [other, title] of Object.entries(panels)) {
        expect(renderer!.root.findAllByProps({ 'aria-labelledby': title })).toHaveLength(
          other === route ? 1 : 0,
        );
      }
      expect(renderer!.root.findAllByProps({ className: 'verification-box' })).toHaveLength(0);
      expect(renderer!.root.findAllByProps({ name: 'url' })).toHaveLength(0);
      expect(renderer!.root.findAllByProps({ 'aria-label': 'Organization summary' })).toHaveLength(
        0,
      );
    },
  );

  it('leaves account settings for Billing/Organization and restores settings through history', async () => {
    const browser = await renderAt('#sites');
    await clickButton(renderer!.root.findByProps({ 'aria-label': 'Open account menu' }));
    act(() => {
      browser.location.hash = renderer!.root
        .findByProps({ 'aria-label': 'Account menu' })
        .findByProps({ href: '#profile' }).props.href;
    });
    expect(browser.location.hash).toBe('#profile');
    expect(renderer!.root.findByType('h1').children).toEqual(['Personal information']);
    await clickButton(renderer!.root.findByProps({ 'aria-label': 'Open account menu' }));
    act(() => {
      browser.location.hash = renderer!.root
        .findByProps({ 'aria-label': 'Account menu' })
        .findByProps({ href: '#billing' }).props.href;
    });
    expectWorkspace('billing');
    await act(async () => {
      browser.history.back();
      await Promise.resolve();
    });
    expect(renderer!.root.findByType('h1').children).toEqual(['Personal information']);
    await clickButton(renderer!.root.findByProps({ 'aria-label': 'Open account menu' }));
    act(() => {
      browser.location.hash = renderer!.root
        .findByProps({ 'aria-label': 'Account menu' })
        .findByProps({ href: '#organization' }).props.href;
    });
    expectWorkspace('organization');
    act(() => {
      browser.location.hash = '#workspace-content';
    });
    expectWorkspace('organization');
  });
});
