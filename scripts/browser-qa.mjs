/* global document, window */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('../apps/worker/node_modules/playwright');
const axe = require('../apps/worker/node_modules/axe-core');

const isWindows = process.platform === 'win32';
const PORT = 3005;
const BASE_URL = `http://localhost:${PORT}`;
const ARTIFACT_DIR = join(process.cwd(), 'test-results', 'browser-qa');

if (!existsSync(ARTIFACT_DIR)) {
  mkdirSync(ARTIFACT_DIR, { recursive: true });
}

async function waitForServer(url, timeoutMs = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.status === 200) return true;
    } catch {
      // ignore until server is up
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Server failed to start at ${url} within ${timeoutMs}ms`);
}

async function checkAccessibility(page, label) {
  await page.addScriptTag({ content: axe.source });
  const violations = await page.evaluate(async () => {
    const results = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return results.violations.map(({ id, impact, nodes }) => ({
      id,
      impact,
      targets: nodes.map(({ target }) => target.join(' ')).slice(0, 3),
      count: nodes.length,
    }));
  });
  if (violations.length) {
    throw new Error(`${label} accessibility violations: ${JSON.stringify(violations)}`);
  }
  console.log(`✅ ${label}: axe-core WCAG 2.1 A/AA checks passed`);
}

async function checkAccountMenuKeyboard(page) {
  const trigger = page.getByRole('button', { name: 'Open account menu' });
  const menu = page.getByRole('menu', { name: 'Account menu' });
  const expectFocusedItem = async (name) => {
    if (
      !(await menu
        .getByRole('menuitem', { name, exact: true })
        .evaluate((el) => el === document.activeElement))
    )
      throw new Error(`Account menu keyboard focus did not reach ${name}`);
  };

  await trigger.focus();
  await page.keyboard.press('ArrowDown');
  await menu.waitFor({ state: 'visible', timeout: 3000 });
  await expectFocusedItem('Personal information');
  await page.keyboard.press('ArrowUp');
  await expectFocusedItem('Sign out');
  await page.keyboard.press('ArrowDown');
  await expectFocusedItem('Personal information');
  await page.keyboard.press('s');
  await expectFocusedItem('Security');
  await page.keyboard.press('s');
  await expectFocusedItem('Sessions');
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden' });
  if (!(await trigger.evaluate((el) => el === document.activeElement)))
    throw new Error('Escape did not return focus to the account trigger');

  await page.keyboard.press('ArrowUp');
  await menu.waitFor({ state: 'visible' });
  await expectFocusedItem('Sign out');
  await page.keyboard.press('Home');
  await page.keyboard.press('Tab');
  await menu.waitFor({ state: 'hidden', timeout: 3000 });
  if (await trigger.evaluate((el) => el === document.activeElement))
    throw new Error('Tab did not continue beyond the account menu');

  await trigger.click();
  await page.keyboard.press('Shift+Tab');
  await menu.waitFor({ state: 'hidden', timeout: 3000 });
  await trigger.click();
  await page.getByRole('link', { name: 'Overview', exact: true }).focus();
  await menu.waitFor({ state: 'hidden', timeout: 3000 });

  await trigger.click();
  await page.keyboard.press('Space');
  await page.getByRole('heading', { name: 'Personal information', exact: true }).waitFor();
  await menu.waitFor({ state: 'hidden' });
  if (!(await trigger.evaluate((el) => el === document.activeElement)))
    throw new Error('Account navigation left focus on a removed menu item');
  console.log(
    '✅ Account menu: keyboard opening, wrapping, typeahead, Tab, Space, and focus recovery',
  );
}

// Mock payloads for commercial SaaS testing
const mockOrganization = { id: 'org-1', name: 'Acme Commerce', slug: 'acme-commerce' };
const mockUser = {
  id: 'usr-1',
  email: 'merchant@acme.test',
  displayName: 'Alex Merchant',
  emailVerifiedAt: '2026-09-01T00:00:00Z',
  emailVerificationRequired: false,
  phoneNumber: null,
  phoneVerifiedAt: null,
  passwordChangedAt: '2026-08-20T00:00:00Z',
  createdAt: '2026-08-01T00:00:00Z',
};
const mockSession = {
  user: mockUser,
  activeOrganizationId: mockOrganization.id,
  organizations: [{ organization: mockOrganization, role: 'owner' }],
};
const mockSites = [
  {
    id: 'site-1',
    name: 'Acme Online Store',
    origin: 'https://store.acme.test',
    normalizedOrigin: 'https://store.acme.test',
    status: 'active',
    verificationExpiresAt: '2027-09-01T00:00:00Z',
    createdAt: '2026-08-15T00:00:00Z',
    updatedAt: '2026-09-01T00:00:00Z',
    monitoring: {
      openIssues: 3,
      regressedIssues: 1,
      fixedIssues: 5,
      latestScan: {
        id: 'scan-1',
        status: 'running',
        createdAt: '2026-09-10T12:00:00Z',
        newIssues: 0,
      },
    },
  },
];
const mockScans = {
  items: [
    {
      id: 'scan-1',
      siteId: 'site-1',
      status: 'running',
      createdAt: '2026-09-10T12:00:00Z',
      pagesCompleted: 4,
      pagesDiscovered: 10,
      pagesFailed: 0,
      coverageComplete: false,
      _count: { occurrences: 3 },
      newIssues: 0,
      fixedIssues: 0,
      regressedIssues: 0,
      pages: [],
    },
    {
      id: 'scan-0',
      siteId: 'site-1',
      status: 'completed',
      createdAt: '2026-09-09T12:00:00Z',
      pagesCompleted: 10,
      pagesDiscovered: 10,
      pagesFailed: 0,
      coverageComplete: true,
      _count: { occurrences: 3 },
      newIssues: 1,
      fixedIssues: 2,
      regressedIssues: 0,
      pages: [
        {
          id: 'page-1',
          finalUrl: 'https://acme.example.com/',
          normalizedRoute: '/',
          outcome: 'completed',
          issueCount: 2,
          occurrences: [],
          artifacts: [],
        },
      ],
    },
  ],
  total: 2,
  page: 1,
  limit: 20,
};
const mockIssues = {
  items: [
    {
      id: 'issue-1',
      axeRuleId: 'image-alt',
      title: 'Images must have alternate text',
      impact: 'critical',
      normalizedRoute: '/products/hero',
      status: 'open',
      firstSeenAt: '2026-08-20T00:00:00Z',
      lastSeenAt: '2026-09-10T12:00:00Z',
      _count: { occurrences: 2 },
      occurrences: [
        {
          id: 'occ-1',
          createdAt: '2026-09-10T12:00:00Z',
          summary: 'Missing alt attribute on promotional image',
          htmlSnippet: '<img src="/banner.jpg" class="hero-img">',
          stableLocator: 'main > .hero > img',
          scannedPage: {
            normalizedRoute: '/products/hero',
            artifacts: [
              {
                id: 'art-1',
                createdAt: '2026-09-10T12:00:00Z',
                retentionUntil: '2026-10-10T12:00:00Z',
                byteSize: 204800,
              },
            ],
          },
        },
      ],
    },
    {
      id: 'issue-2',
      axeRuleId: 'color-contrast',
      title: 'Elements must have sufficient color contrast',
      impact: 'serious',
      normalizedRoute: '/checkout',
      status: 'regressed',
      firstSeenAt: '2026-08-21T00:00:00Z',
      lastSeenAt: '2026-09-10T12:00:00Z',
      _count: { occurrences: 1 },
      occurrences: [],
    },
    {
      id: 'issue-3',
      axeRuleId: 'link-name',
      title: 'Links must have discernible text',
      impact: 'moderate',
      normalizedRoute: '/footer',
      status: 'open',
      firstSeenAt: '2026-08-22T00:00:00Z',
      lastSeenAt: '2026-09-10T12:00:00Z',
      _count: { occurrences: 1 },
      occurrences: [],
    },
  ],
  total: 3,
  page: 1,
  limit: 25,
};
const mockDashboard = {
  organization: mockOrganization,
  sites: { active: 1, verified: 1, unverified: 0 },
  scans: { active: 1, recentFailures: 0, recentPartial: 0 },
  issues: { open: 3, regressed: 1, fixed: 5, ignored: 0 },
  sitesWithRegressions: 1,
  recentScans: mockScans.items,
};
const mockBilling = {
  plan: 'growth',
  planName: 'Growth',
  status: 'active',
  cancelAtPeriodEnd: false,
  currentPeriodEnd: '2026-10-01T00:00:00Z',
  hasBillingCustomer: true,
  checkoutAvailable: true,
  availablePlans: [
    {
      key: 'starter',
      name: 'Starter',
      entitlements: {
        maximumSites: 3,
        maximumScansPerPeriod: 30,
        maximumPages: 25,
        artifactOrganizationQuotaBytes: 52428800,
        artifactRetentionDays: 14,
      },
    },
    {
      key: 'growth',
      name: 'Growth',
      entitlements: {
        maximumSites: 10,
        maximumScansPerPeriod: 100,
        maximumPages: 50,
        artifactOrganizationQuotaBytes: 104857600,
        artifactRetentionDays: 30,
      },
    },
    {
      key: 'agency',
      name: 'Agency',
      entitlements: {
        maximumSites: 50,
        maximumScansPerPeriod: 500,
        maximumPages: 100,
        artifactOrganizationQuotaBytes: 524288000,
        artifactRetentionDays: 90,
      },
    },
  ],
  entitlements: {
    maximumSites: 10,
    maximumScansPerPeriod: 100,
    maximumPages: 50,
    artifactOrganizationQuotaBytes: 104857600,
    artifactRetentionDays: 30,
  },
  usage: {
    sites: 1,
    scansThisPeriod: 12,
    retainedArtifactBytes: 5242880,
  },
};
const mockSiteDashboard = {
  site: mockSites[0],
  latestScan: mockScans.items[0],
  issues: { open: 3, regressed: 1, fixed: 5, ignored: 0 },
  manualReview: { total: 10, reviewed: 4, byStatus: { pass: 3, fail: 1 } },
};
const mockManualChecks = {
  checklistVersion: 1,
  total: 10,
  reviewed: 4,
  checks: [
    {
      id: 'chk-1',
      category: 'keyboard-navigation',
      title: 'Focus visible on interactive controls',
      guidance: 'Verify keyboard focus is visible at all times during tabbing.',
      status: 'pass',
      notes: 'All buttons and links show outline',
      reviewedAt: '2026-09-08T10:00:00Z',
      assignee: { id: 'usr-1', displayName: 'Alex Merchant' },
    },
  ],
};

function setupApiRoutes(page, authenticated = false, supportAvailable = true) {
  let signedIn = authenticated;
  let mockMembers = [
    {
      id: 'membership-owner',
      role: 'owner',
      createdAt: '2026-08-15T00:00:00Z',
      user: mockUser,
    },
    {
      id: 'membership-member',
      role: 'member',
      createdAt: '2026-09-01T00:00:00Z',
      user: { id: 'usr-2', email: 'member@acme.test', displayName: 'Sam Teammate' },
    },
  ];
  return page.route('**/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const method = route.request().method();

    if (path === '/v1/support' && method === 'POST') {
      if (!supportAvailable) {
        return route.fulfill({
          status: 503,
          contentType: 'application/problem+json',
          body: JSON.stringify({
            title: 'Support delivery unavailable',
            detail: 'Your message was not sent. Please try again later.',
          }),
        });
      }
      return route.fulfill({
        status: 202,
        contentType: 'application/json',
        body: JSON.stringify({ accepted: true }),
      });
    }

    if ((path === '/v1/auth/login' || path === '/v1/auth/signup') && method === 'POST') {
      signedIn = true;
      return route.fulfill({
        status: path.endsWith('signup') ? 201 : 200,
        contentType: 'application/json',
        body: JSON.stringify({ user: mockUser }),
      });
    }

    if (path === '/v1/auth/forgot-password' && method === 'POST') {
      return route.fulfill({
        status: 202,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Reset instructions accepted.' }),
      });
    }

    if (path === '/v1/auth/session') {
      if (!signedIn) {
        return route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'Unauthorized' }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockSession),
      });
    }

    if (!signedIn) {
      return route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Unauthorized' }),
      });
    }

    if (path === '/v1/dashboard') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockDashboard),
      });
    }
    if (path === '/v1/sites') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockSites),
      });
    }
    if (path === '/v1/billing') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockBilling),
      });
    }
    if (path.endsWith('/dashboard')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockSiteDashboard),
      });
    }
    if (path.endsWith('/manual-checks')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockManualChecks),
      });
    }
    if (path.endsWith('/issues')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockIssues),
      });
    }
    if (path.includes('/issues/issue-1')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockIssues.items[0]),
      });
    }
    if (path.endsWith('/scans')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockScans),
      });
    }
    if (path.includes('/scans/scan-0')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockScans.items[1]),
      });
    }
    if (path.includes('/scans/scan-1')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockScans.items[0]),
      });
    }
    if (path.endsWith('/memberships') && method === 'POST') {
      const body = route.request().postDataJSON();
      mockMembers = [
        ...mockMembers,
        {
          id: 'membership-added',
          role: body.role,
          createdAt: '2026-09-15T00:00:00Z',
          user: { id: 'usr-added', email: body.email, displayName: null },
        },
      ];
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify(mockMembers.at(-1)),
      });
    }
    if (path.includes('/memberships/') && method === 'PATCH') {
      const membershipId = path.split('/').at(-1);
      const body = route.request().postDataJSON();
      mockMembers = mockMembers.map((member) =>
        member.id === membershipId ? { ...member, role: body.role } : member,
      );
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockMembers.find(({ id }) => id === membershipId)),
      });
    }
    if (path.includes('/memberships/') && method === 'DELETE') {
      const membershipId = path.split('/').at(-1);
      mockMembers = mockMembers.filter(({ id }) => id !== membershipId);
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith('/memberships')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockMembers),
      });
    }
    if (path.includes('/profile/sessions')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            id: 'session-current',
            current: true,
            createdAt: '2026-09-10T12:00:00Z',
            lastUsedAt: '2026-09-16T17:30:00Z',
            expiresAt: '2026-10-10T12:00:00Z',
          },
          {
            id: 'session-other',
            current: false,
            createdAt: '2026-09-08T08:00:00Z',
            lastUsedAt: '2026-09-15T09:15:00Z',
            expiresAt: '2026-10-08T08:00:00Z',
          },
        ]),
      });
    }
    if (path.includes('/profile')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockUser),
      });
    }

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({}),
    });
  });
}

async function runQA() {
  console.log('🚀 Starting Next.js web production server on port ' + PORT + '...');
  const server = spawn(
    process.execPath,
    [
      join(process.cwd(), 'apps', 'web', 'node_modules', 'next', 'dist', 'bin', 'next'),
      'start',
      join(process.cwd(), 'apps', 'web'),
      '-p',
      String(PORT),
    ],
    {
      stdio: 'pipe',
      detached: false,
    },
  );

  server.stdout.on('data', (d) => {
    const msg = d.toString();
    if (msg.includes('Ready in') || msg.includes('started server')) {
      console.log('Next.js server log:', msg.trim());
    }
  });

  server.stderr.on('data', (d) => {
    console.error('Next.js server stderr:', d.toString().trim());
  });

  try {
    await waitForServer(BASE_URL);
    console.log('✅ Next.js production server is live at ' + BASE_URL);

    console.log('🌐 Launching Chromium browser...');
    const browser = await chromium.launch({ headless: true });

    // ==========================================
    // PART 1: PUBLIC / UNAUTHENTICATED FLOWS
    // ==========================================
    console.log('\n=== PART 1: PUBLIC / UNAUTHENTICATED EXPERIENCE ===');

    // 1.1 Desktop Public Landing & Auth Form
    {
      console.log('\n--- 1.1 Desktop Viewport (1440x900) - Public Landing ---');
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      const consoleErrors = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => consoleErrors.push(err.message));

      await setupApiRoutes(page, false);
      const publicRoutes = [
        '/',
        '/product',
        '/workflow',
        '/reports',
        '/security',
        '/contact',
        '/signin',
        '/signup',
      ];
      for (const publicRoute of publicRoutes) {
        await page.goto(BASE_URL + publicRoute, { waitUntil: 'networkidle' });
        await page.reload({ waitUntil: 'networkidle' });
        if ((await page.locator('main h1').count()) !== 1)
          throw new Error(`Desktop ${publicRoute} does not expose one primary heading`);
        const routeOverflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth,
        );
        if (routeOverflow) throw new Error(`Desktop ${publicRoute} has horizontal overflow`);
        await checkAccessibility(page, `Desktop public route ${publicRoute}`);
      }

      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await page
        .getByRole('navigation', { name: 'Public navigation' })
        .getByRole('link', { name: 'Workflow', exact: true })
        .click();
      await page.waitForURL('**/workflow');
      await page.goBack();
      await page.waitForURL(BASE_URL + '/');
      await page.goForward();
      await page.waitForURL('**/workflow');
      await page.screenshot({
        path: join(ARTIFACT_DIR, 'workflow-1440px.png'),
        fullPage: true,
      });
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await page
        .getByRole('navigation', { name: 'Platform navigation' })
        .getByRole('link', { name: 'Client reports', exact: true })
        .click();
      await page.waitForURL('**/reports');
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await page
        .getByRole('link', { name: /Get started/u })
        .first()
        .click();
      await page.waitForURL('**/signup');
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await page.getByRole('link', { name: 'Sign in', exact: true }).first().click();
      await page.waitForURL('**/signin');

      await page.goto(BASE_URL, { waitUntil: 'networkidle' });

      const title = await page.title();
      console.log(`Page title: "${title}"`);
      if (!title.includes('AccessPulse')) throw new Error('Missing AccessPulse in title');

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      if (overflow) throw new Error('Desktop public landing has horizontal overflow');
      await checkAccessibility(page, 'Desktop public landing');

      await page.goto(BASE_URL + '/contact', { waitUntil: 'networkidle' });
      const supportForm = page.getByRole('form', { name: 'Contact AccessPulse support' });
      await supportForm.getByLabel('Name').fill('Browser QA');
      await supportForm.getByLabel('Email').fill('qa@example.test');
      await supportForm.getByLabel('Subject').fill('Support delivery test');
      await supportForm
        .getByLabel('Message')
        .fill('This checks that the support form only confirms an accepted backend request.');
      await supportForm.getByRole('button', { name: 'Send support request' }).click();
      await supportForm.getByRole('status').waitFor({ state: 'visible' });

      // Test auth recovery mode switching.
      await page.goto(BASE_URL + '/signin', { waitUntil: 'networkidle' });
      await page.click('button:has-text("Forgot password?")');
      await page.waitForTimeout(200);
      const forgotHeading = await page.textContent('h1#auth-title');
      if (!forgotHeading.includes('Forgot password'))
        throw new Error('Forgot password heading mismatch');

      await page.click('button:has-text("Back to sign in")');
      await page.waitForTimeout(200);

      // Logged-out product access must return to sign in without a redirect loop.
      await page.goto(BASE_URL + '/app', { waitUntil: 'networkidle' });
      await page.waitForURL('**/signin?next=/app');

      const shot = join(ARTIFACT_DIR, 'logged-out-1440px.png');
      await page.screenshot({ path: shot, fullPage: true });
      console.log(`📸 Saved desktop public screenshot to ${shot}`);

      const unexpectedErrors = consoleErrors.filter(
        (err) => !err.includes('401') && !err.includes('Unauthorized'),
      );
      if (unexpectedErrors.length > 0)
        throw new Error(`Console errors on desktop: ${unexpectedErrors}`);
      console.log('✅ Zero unexpected console errors on Desktop public view');
      await context.close();
    }

    for (const viewport of [
      { width: 1024, height: 768 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
      { width: 320, height: 640 },
    ]) {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      await setupApiRoutes(page, false);
      for (const publicRoute of [
        '/',
        '/product',
        '/workflow',
        '/reports',
        '/security',
        '/contact',
        '/signin',
        '/signup',
      ]) {
        await page.goto(BASE_URL + publicRoute, { waitUntil: 'networkidle' });
        const dimensions = await page.evaluate(() => ({
          clientWidth: document.documentElement.clientWidth,
          scrollWidth: document.documentElement.scrollWidth,
          headingVisible: Boolean(document.querySelector('main h1')?.getClientRects().length),
        }));
        if (dimensions.scrollWidth > dimensions.clientWidth)
          throw new Error(
            `${viewport.width}px public ${publicRoute} overflows to ${dimensions.scrollWidth}px`,
          );
        if (!dimensions.headingVisible)
          throw new Error(`${viewport.width}px public ${publicRoute} clips its primary heading`);
      }
      if (viewport.width === 320) {
        await page.goto(BASE_URL + '/workflow', { waitUntil: 'networkidle' });
        await checkAccessibility(page, '320px workflow page');
        await page.screenshot({
          path: join(ARTIFACT_DIR, 'workflow-320px.png'),
          fullPage: true,
        });
      }
      await context.close();
      console.log(`✅ Public routes reflow at ${viewport.width}px`);
    }

    // 1.2 Auth submission and support failure truthfulness.
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      await setupApiRoutes(page, false, false);

      await page.goto(BASE_URL + '/contact', { waitUntil: 'networkidle' });
      const supportForm = page.getByRole('form', { name: 'Contact AccessPulse support' });
      await supportForm.getByLabel('Name').fill('Browser QA');
      await supportForm.getByLabel('Email').fill('qa@example.test');
      await supportForm.getByLabel('Subject').fill('Unavailable delivery test');
      await supportForm
        .getByLabel('Message')
        .fill('This request must display failure and must never claim that it was delivered.');
      await supportForm.getByRole('button', { name: 'Send support request' }).click();
      await supportForm.getByRole('alert').waitFor({ state: 'visible' });
      if ((await supportForm.getByRole('status').count()) !== 0)
        throw new Error('Unavailable support delivery displayed a success state');

      await page.goto(BASE_URL + '/signin', { waitUntil: 'networkidle' });
      await page.getByLabel('Email').fill('merchant@acme.test');
      await page.getByLabel('Password').fill('correct horse battery staple');
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await page.waitForURL('**/app');
      await page.getByRole('heading', { name: 'Acme Commerce' }).waitFor();
      await context.close();

      const signupContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const signupPage = await signupContext.newPage();
      await setupApiRoutes(signupPage, false);
      await signupPage.goto(BASE_URL + '/signup', { waitUntil: 'networkidle' });
      await signupPage.getByLabel('Name').fill('Alex Merchant');
      await signupPage.getByLabel('Email').fill('new@acme.test');
      await signupPage.getByLabel('Password').fill('correct horse battery staple');
      await signupPage.getByRole('button', { name: 'Create account' }).click();
      await signupPage.waitForURL('**/app');
      await signupPage.getByRole('heading', { name: 'Acme Commerce' }).waitFor();
      await signupContext.close();

      const errorContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const errorPage = await errorContext.newPage();
      await setupApiRoutes(errorPage, false);
      await errorPage.route('**/v1/auth/login', (route) =>
        route.fulfill({
          status: 401,
          contentType: 'application/problem+json',
          body: JSON.stringify({ detail: 'Email or password is incorrect.' }),
        }),
      );
      await errorPage.goto(BASE_URL + '/signin', { waitUntil: 'networkidle' });
      await errorPage.getByLabel('Email').fill('wrong@acme.test');
      await errorPage.getByLabel('Password').fill('incorrect password value');
      await errorPage.getByRole('button', { name: 'Sign in', exact: true }).click();
      await errorPage.locator('.form-error').waitFor();
      if (!errorPage.url().includes('/signin'))
        throw new Error('Failed sign-in navigated away from the sign-in page');
      await errorContext.close();
    }

    // 1.3 Mobile 320px Public Landing
    {
      console.log('\n--- 1.2 Mobile Viewport (320x640) - Public Landing ---');
      const context = await browser.newContext({ viewport: { width: 320, height: 640 } });
      const page = await context.newPage();
      const consoleErrors = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => consoleErrors.push(err.message));

      await setupApiRoutes(page, false);
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });

      await page.getByRole('button', { name: 'Open public navigation menu' }).click();
      await page.getByRole('link', { name: 'Product', exact: true }).click();
      await page.waitForURL('**/product');
      await page.goBack();
      await page.waitForURL(BASE_URL + '/');
      await page.goForward();
      await page.waitForURL('**/product');

      const { scrollWidth, clientWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      console.log(
        `320px Public Landing check: scrollWidth=${scrollWidth}, clientWidth=${clientWidth}`,
      );
      if (scrollWidth > 320) {
        const overflowElements = await page.evaluate(() =>
          Array.from(document.querySelectorAll('*'))
            .filter((element) => {
              const bounds = element.getBoundingClientRect();
              return bounds.right > window.innerWidth || element.scrollWidth > window.innerWidth;
            })
            .map((element) => ({
              tag: element.tagName,
              className: element.className,
              width: Math.round(element.getBoundingClientRect().width),
              right: Math.round(element.getBoundingClientRect().right),
              scrollWidth: element.scrollWidth,
            }))
            .slice(0, 12),
        );
        console.log('Public mobile overflow elements:', JSON.stringify(overflowElements));
        throw new Error(`Mobile 320px public landing overflow: ${scrollWidth} > 320`);
      }
      await checkAccessibility(page, 'Mobile public landing');

      const shot = join(ARTIFACT_DIR, 'logged-out-320px.png');
      await page.screenshot({ path: shot, fullPage: true });
      console.log(`📸 Saved 320px mobile public screenshot to ${shot}`);

      const unexpectedMobileErrors = consoleErrors.filter(
        (err) => !err.includes('401') && !err.includes('Unauthorized'),
      );
      if (unexpectedMobileErrors.length > 0)
        throw new Error(`Console errors on mobile: ${unexpectedMobileErrors}`);
      console.log('✅ Zero unexpected console errors on 320px mobile public view');
      await context.close();
    }

    // ==========================================
    // PART 2: AUTHENTICATED COMMERCIAL SAAS FLOWS
    // ==========================================
    console.log('\n=== PART 2: AUTHENTICATED COMMERCIAL SAAS DASHBOARD ===');

    // 2.1 Desktop Authenticated Dashboard (1440x900)
    {
      console.log('\n--- 2.1 Desktop Viewport (1440x900) - Full SaaS Experience ---');
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      const consoleErrors = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => consoleErrors.push(err.message));

      await setupApiRoutes(page, true);
      await page.goto(BASE_URL + '/app#overview', { waitUntil: 'networkidle' });

      // Verify dashboard loaded
      const workspaceHeading = await page.textContent('h1#dashboard-title');
      console.log(`Authenticated workspace title: "${workspaceHeading.trim()}"`);
      if (!workspaceHeading.includes('Acme Commerce')) throw new Error('Workspace title mismatch');
      await checkAccessibility(page, 'Desktop dashboard');
      await page.reload({ waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: 'Acme Commerce' }).waitFor();
      await page.goto(BASE_URL + '/app#sites');
      await page.goto(BASE_URL + '/app#overview');
      await page.goBack();
      if (new URL(page.url()).hash !== '#sites')
        throw new Error('Authenticated browser back navigation lost the selected route');
      await page.goForward();
      if (new URL(page.url()).hash !== '#overview')
        throw new Error('Authenticated browser forward navigation lost the selected route');

      // Verify Header Live Scan Tracker Badge
      const hasLiveScanBadge = (await page.locator('.header-live-scan-badge').count()) > 0;
      console.log(`Header Live Scan Tracker badge visible: ${hasLiveScanBadge}`);
      if (!hasLiveScanBadge)
        throw new Error('Missing live scan tracker badge in header during active scan');
      if ((await page.getByLabel('Open My Profile').count()) !== 0)
        throw new Error('Duplicate top-right profile trigger is still present');

      console.log('Testing the account popup and account settings routes...');
      const accountTrigger = page.getByRole('button', { name: 'Open account menu' });
      if ((await accountTrigger.count()) !== 1)
        throw new Error('Expected one bottom-sidebar account entry point');
      if ((await page.getByRole('menu', { name: 'Account menu' }).count()) !== 0)
        throw new Error('Account menu should be closed initially');
      await accountTrigger.click();
      const accountNavigation = page.getByRole('menu', { name: 'Account menu' });
      for (const label of [
        'Personal information',
        'Email & password',
        'Security',
        'Sessions',
        'Contact support',
        'Team & organization',
        'Billing',
        'Sign out',
      ]) {
        await accountNavigation.getByText(label, { exact: true }).waitFor({ state: 'visible' });
      }
      if ((await accountNavigation.getByRole('separator').count()) !== 1)
        throw new Error('Account menu is missing the sign-out separator');
      await page.keyboard.press('End');
      if ((await page.evaluate(() => document.activeElement?.textContent?.trim())) !== 'Sign out')
        throw new Error('End did not move focus to the final account menu item');
      await page.keyboard.press('Home');
      if (
        (await page.evaluate(() => document.activeElement?.textContent?.trim())) !==
        'Personal information'
      )
        throw new Error('Home did not move focus to the first account menu item');
      await checkAccessibility(page, 'Desktop account menu');
      await page.screenshot({
        path: join(ARTIFACT_DIR, 'dashboard-account-menu-1440px.png'),
        fullPage: true,
      });
      await page.keyboard.press('Escape');
      await accountNavigation.waitFor({ state: 'hidden' });
      if ((await accountTrigger.getAttribute('aria-expanded')) !== 'false')
        throw new Error('Escape did not collapse the account menu');
      await accountTrigger.click();
      await page.locator('h1#dashboard-title').click();
      await accountNavigation.waitFor({ state: 'hidden' });
      await checkAccountMenuKeyboard(page);
      await page.goto(BASE_URL + '/app#profile', { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: 'Personal information' }).waitFor();
      await page.getByLabel('Display name').waitFor();
      await checkAccessibility(page, 'Desktop personal information');
      await page.goto(BASE_URL + '/app#email-password', { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: 'Email & password' }).waitFor();
      await page.getByRole('button', { name: 'Change password' }).waitFor();
      await checkAccessibility(page, 'Desktop email and password');
      await page.goto(BASE_URL + '/app#security', { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: 'Security' }).waitFor();
      await checkAccessibility(page, 'Desktop account security');
      await page.goto(BASE_URL + '/app#sessions', { waitUntil: 'networkidle' });
      await page.getByText('Current session', { exact: true }).waitFor();
      await page.getByText('Other active session', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Sign out all other sessions' }).waitFor();
      await checkAccessibility(page, 'Desktop account sessions');
      await page.screenshot({
        path: join(ARTIFACT_DIR, 'dashboard-account-sessions-1440px.png'),
        fullPage: true,
      });

      // Save Overview screenshot
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: join(ARTIFACT_DIR, 'dashboard-overview-1440px.png'),
        fullPage: true,
      });

      // Capture route empty states / selectors before website selection
      await page.evaluate(() => {
        window.location.hash = '#scans';
      });
      await page.waitForTimeout(300);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: join(ARTIFACT_DIR, 'dashboard-scans-selector-1440px.png'),
        fullPage: true,
      });

      await page.evaluate(() => {
        window.location.hash = '#issues';
      });
      await page.waitForTimeout(300);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: join(ARTIFACT_DIR, 'dashboard-issues-selector-1440px.png'),
        fullPage: true,
      });

      await page.evaluate(() => {
        window.location.hash = '#manual-review';
      });
      await page.waitForTimeout(300);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: join(ARTIFACT_DIR, 'dashboard-manual-review-selector-1440px.png'),
        fullPage: true,
      });

      console.log('Testing Team list, add, role, and removal flows...');
      await page.goto(BASE_URL + '/app#organization', { waitUntil: 'networkidle' });
      await page.locator('.team-list li').first().waitFor({ state: 'visible' });
      if ((await page.locator('.team-list li').count()) !== 2)
        throw new Error('Team list did not load the scoped members');
      const addMemberForm = page.getByRole('form', { name: 'Add team member' });
      await addMemberForm.getByLabel('Account email').fill('new-member@acme.test');
      await addMemberForm.getByLabel('Access level').selectOption('admin');
      await addMemberForm.getByRole('button', { name: 'Add team member' }).click();
      await page.getByText('new-member@acme.test', { exact: true }).waitFor({ state: 'visible' });
      let addedMemberRow = page
        .locator('.team-list li')
        .filter({ hasText: 'new-member@acme.test' });
      await addedMemberRow.getByLabel('Role for new-member@acme.test').selectOption('member');
      await addedMemberRow.getByRole('button', { name: 'Save role' }).click();
      addedMemberRow = page.locator('.team-list li').filter({ hasText: 'new-member@acme.test' });
      await addedMemberRow.getByText('Remove access for new-member@acme.test').click();
      await addedMemberRow.getByRole('button', { name: 'Remove team access' }).click();
      await page.getByText('new-member@acme.test', { exact: true }).waitFor({ state: 'hidden' });
      if ((await page.locator('.team-list li').count()) !== 2)
        throw new Error('Team removal did not refresh the scoped member list');
      await checkAccessibility(page, 'Desktop Team and organization');
      await page.screenshot({
        path: join(ARTIFACT_DIR, 'dashboard-team-1440px.png'),
        fullPage: true,
      });

      await page.goto(BASE_URL + '/app#support', { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: 'How can we help?' }).waitFor({ state: 'visible' });
      await checkAccessibility(page, 'Authenticated support page');
      await page.screenshot({
        path: join(ARTIFACT_DIR, 'dashboard-support-1440px.png'),
        fullPage: true,
      });

      // Navigate to Websites list and select website
      console.log('Testing #sites and choosing a website...');
      await page.goto(BASE_URL + '/app#sites', { waitUntil: 'networkidle' });
      await page.click('.site-row');
      await page.waitForTimeout(300);
      const hasQuickActions = (await page.locator('.site-quick-actions').count()) > 0;
      console.log(`Site quick actions bar present: ${hasQuickActions}`);
      if (!hasQuickActions) throw new Error('Missing site quick actions in site-overview');

      // Navigate to Scans view via in-app navigation
      console.log('Testing #scans view...');
      const scanLink = page
        .locator('.site-quick-actions a[href="#scans"], .section-tabs a[href="#scans"]')
        .first();
      if ((await scanLink.count()) > 0) {
        await scanLink.click();
      } else {
        await page.evaluate(() => {
          window.location.hash = '#scans';
        });
      }
      await page.waitForTimeout(400);
      const hasLiveTracker = (await page.locator('.scan-live-tracker').count()) > 0;
      console.log(`Live scan tracker card present in scans panel: ${hasLiveTracker}`);
      if (!hasLiveTracker) throw new Error('Missing live scan tracker in scans panel');

      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: join(ARTIFACT_DIR, 'dashboard-scans-1440px.png'),
        fullPage: true,
      });

      // Navigate to Issues view
      console.log('Testing #issues view & 1-click severity filter pills...');
      const issuesLink = page
        .locator('.site-quick-actions a[href="#issues"], .section-tabs a[href="#issues"]')
        .first();
      if ((await issuesLink.count()) > 0) {
        await issuesLink.click();
      } else {
        await page.evaluate(() => {
          window.location.hash = '#issues';
        });
      }
      await page.waitForTimeout(400);
      const pillCount = await page.locator('.impact-pill').count();
      console.log(`Impact filter pills count: ${pillCount}`);
      if (pillCount < 5) throw new Error(`Expected at least 5 impact pills, got ${pillCount}`);

      // Counts derived from one page of results must not masquerade as website totals.
      if ((await page.locator('.impact-pill .pill-count').count()) !== 0)
        throw new Error('Severity filter shows unscoped counts');

      // Click "Critical" pill to filter
      await page.click('.impact-pill-critical');
      await page.waitForTimeout(200);
      const isCriticalActive = await page.evaluate(() =>
        document.querySelector('.impact-pill-critical')?.classList.contains('active'),
      );
      console.log(`Critical pill active state after click: ${isCriticalActive}`);
      if (!isCriticalActive) throw new Error('Critical pill did not become active');
      if (
        !(await page.locator('.impact-pill-critical').getAttribute('aria-pressed'))?.includes(
          'true',
        )
      )
        throw new Error('Critical filter state is not exposed accessibly');

      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: join(ARTIFACT_DIR, 'dashboard-issues-1440px.png'),
        fullPage: true,
      });

      // Test issue detail remediation view
      console.log('Testing issue detail and remediation view...');
      await page.click('button:has-text("View problem and fix")');
      await page.waitForTimeout(200);
      const remediationGridCount = await page.locator('.remediation-grid').count();
      console.log(`Remediation grid present: ${remediationGridCount > 0}`);
      if (remediationGridCount === 0)
        throw new Error('Remediation grid not displayed in issue detail');
      await checkAccessibility(page, 'Desktop issue detail');

      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: join(ARTIFACT_DIR, 'dashboard-issue-detail-1440px.png'),
        fullPage: true,
      });

      // Navigate to Billing
      console.log('Testing #billing view & quota meters...');
      const billingLink = page.locator('a[href="#billing"]').first();
      if ((await billingLink.count()) > 0) {
        await billingLink.click();
      } else {
        await page.evaluate(() => {
          window.location.hash = '#billing';
        });
      }
      await page.waitForTimeout(400);
      const meterCount = await page.locator('.metric-meter').count();
      console.log(`Capacity usage meters count: ${meterCount}`);
      if (meterCount < 2) throw new Error('Missing capacity usage meters in billing');

      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: join(ARTIFACT_DIR, 'dashboard-billing-1440px.png'),
        fullPage: true,
      });

      if (consoleErrors.length > 0)
        throw new Error(`Console errors on authenticated desktop: ${consoleErrors}`);
      console.log('✅ Zero console errors on Authenticated Desktop');
      await context.close();
    }

    // 2.2 Tablet Viewport (768x1024) - Authenticated
    {
      console.log('\n--- 2.2 Tablet Viewport (768x1024) - Authenticated ---');
      const context = await browser.newContext({ viewport: { width: 768, height: 1024 } });
      const page = await context.newPage();
      await setupApiRoutes(page, true);
      await page.goto(BASE_URL + '/app#overview', { waitUntil: 'networkidle' });

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      console.log(`Tablet authenticated overflow: ${overflow}`);
      if (overflow) throw new Error('Tablet layout has horizontal overflow');
      await checkAccountMenuKeyboard(page);

      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: join(ARTIFACT_DIR, 'dashboard-tablet-768px.png'),
        fullPage: true,
      });
      await context.close();
    }

    {
      const context = await browser.newContext({ viewport: { width: 1024, height: 768 } });
      const page = await context.newPage();
      await setupApiRoutes(page, true);
      await page.goto(BASE_URL + '/app#sites', { waitUntil: 'networkidle' });
      await page.click('.site-row');
      for (const route of [
        'overview',
        'sites',
        'site-overview',
        'scans',
        'issues',
        'manual-review',
        'evidence',
        'organization',
        'billing',
        'profile',
        'email-password',
        'security',
        'sessions',
        'support',
      ]) {
        await page.evaluate((next) => {
          window.location.hash = '#' + next;
        }, route);
        await page.waitForTimeout(100);
        const width = await page.evaluate(() => document.documentElement.scrollWidth);
        if (width > 1024) throw new Error(`1024px #${route} overflows to ${width}px`);
      }
      await checkAccountMenuKeyboard(page);
      await context.close();
      console.log('✅ 1024px authenticated routes have no horizontal overflow');
    }

    // 2.3 Mobile Viewport (320x640) - Authenticated (Crucial Constraint!)
    {
      console.log('\n--- 2.3 Mobile Viewport (390x844) - Authenticated ---');
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      await setupApiRoutes(page, true);
      await page.goto(BASE_URL + '/app#sites', { waitUntil: 'networkidle' });
      await page.click('.site-row');
      for (const route of [
        'site-overview',
        'issues',
        'organization',
        'profile',
        'email-password',
        'security',
        'sessions',
        'support',
      ]) {
        await page.evaluate((next) => {
          window.location.hash = '#' + next;
        }, route);
        await page.waitForTimeout(200);
        const width = await page.evaluate(() => document.documentElement.scrollWidth);
        if (width > 390) throw new Error(`390px #${route} overflows to ${width}px`);
      }
      await context.close();
      console.log('✅ 390px customer and account routes have no horizontal overflow');
    }

    for (const viewport of [
      { width: 1440, height: 560 },
      { width: 768, height: 480 },
      { width: 390, height: 844 },
      { width: 320, height: 480 },
    ]) {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      await setupApiRoutes(page, true);
      await page.goto(BASE_URL + '/app#overview', { waitUntil: 'networkidle' });
      await checkAccountMenuKeyboard(page);
      await page.getByRole('button', { name: 'Open account menu' }).click();
      const menu = page.getByRole('menu', { name: 'Account menu' });
      const box = await menu.boundingBox();
      if (
        !box ||
        box.x < 0 ||
        box.y < 0 ||
        box.x + box.width > viewport.width ||
        box.y + box.height > viewport.height
      )
        throw new Error(
          `Account menu outside ${viewport.width}x${viewport.height}: ${JSON.stringify(box)}`,
        );
      for (const label of ['Personal information', 'Sign out']) {
        const item = menu.getByRole('menuitem', { name: label, exact: true });
        await item.scrollIntoViewIfNeeded();
        if (
          !(await item.evaluate((el) => {
            const rect = el.getBoundingClientRect();
            return el.contains(
              document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2),
            );
          }))
        )
          throw new Error(`${label} is clipped at ${viewport.width}x${viewport.height}`);
      }
      await page.screenshot({
        path: join(ARTIFACT_DIR, `account-menu-${viewport.width}x${viewport.height}.png`),
      });
      await context.close();
      console.log(
        `✅ Account menu keyboard and visible bounds at ${viewport.width}x${viewport.height}`,
      );
    }

    // 2.4 Mobile Viewport (320x640) - Authenticated (Crucial Constraint!)
    {
      console.log(
        '\n--- 2.4 Mobile Viewport (320x640) - Authenticated Zero-Overflow Validation ---',
      );
      const context = await browser.newContext({ viewport: { width: 320, height: 640 } });
      const page = await context.newPage();
      const consoleErrors = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => consoleErrors.push(err.message));

      await setupApiRoutes(page, true);

      // Select website first so all site-scoped routes have active website context
      await page.goto(BASE_URL + '/app#sites', { waitUntil: 'networkidle' });
      await page.click('.site-row');
      await page.waitForTimeout(200);

      // Verify zero overflow across every customer and account route at 320px.
      const routesToTest = [
        'overview',
        'sites',
        'site-overview',
        'scans',
        'issues',
        'manual-review',
        'evidence',
        'billing',
        'organization',
        'profile',
        'email-password',
        'security',
        'sessions',
        'support',
      ];
      for (const route of routesToTest) {
        await page.evaluate((r) => {
          window.location.hash = '#' + r;
        }, route);
        await page.waitForTimeout(200);
        const { scrollWidth, clientWidth } = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));
        console.log(
          `320px Route #${route}: scrollWidth=${scrollWidth}, clientWidth=${clientWidth}`,
        );
        if (['overview', 'sites', 'scans', 'issues', 'support'].includes(route)) {
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.screenshot({
            path: join(ARTIFACT_DIR, `dashboard-${route}-320px.png`),
            fullPage: true,
          });
        }
        if (scrollWidth > 320) {
          const bad = await page.evaluate(() => {
            return Array.from(document.querySelectorAll('*'))
              .filter((el) => {
                const r = el.getBoundingClientRect();
                return r.right > 320 || el.scrollWidth > 320;
              })
              .map((el) => ({
                tag: el.tagName,
                class: el.className,
                id: el.id,
                r: Math.round(el.getBoundingClientRect().right),
                w: Math.round(el.getBoundingClientRect().width),
                sw: el.scrollWidth,
              }))
              .slice(0, 10);
          });
          console.log('Overflow culprits:', JSON.stringify(bad, null, 2));
          throw new Error(
            `Mobile 320px horizontal overflow on #${route}: scrollWidth=${scrollWidth} > 320`,
          );
        }
      }
      const mobileAccountTrigger = page.getByRole('button', { name: 'Open account menu' });
      await mobileAccountTrigger.click();
      const mobileAccountMenu = page.getByRole('menu', { name: 'Account menu' });
      await mobileAccountMenu.waitFor({ state: 'visible' });
      const menuBox = await mobileAccountMenu.boundingBox();
      if (
        !menuBox ||
        menuBox.x < 0 ||
        menuBox.y < 0 ||
        menuBox.x + menuBox.width > 320 ||
        menuBox.y + menuBox.height > 640
      ) {
        throw new Error(`320px account menu escaped the viewport: ${JSON.stringify(menuBox)}`);
      }
      await checkAccessibility(page, 'Mobile account menu');
      await page.screenshot({
        path: join(ARTIFACT_DIR, 'dashboard-account-menu-320px.png'),
        fullPage: true,
      });
      await page.keyboard.press('Escape');
      await mobileAccountMenu.waitFor({ state: 'hidden' });

      // Check Remediation Grid layout on 320px (MUST BE 1 COLUMN, NOT 2)
      await page.evaluate(() => {
        window.location.hash = '#issues';
      });
      await page.waitForTimeout(200);
      await page.click('button:has-text("View problem and fix")');
      await page.waitForTimeout(200);

      const gridColumns = await page.evaluate(() => {
        const el = document.querySelector('.remediation-grid');
        return el ? window.getComputedStyle(el).gridTemplateColumns : '';
      });
      console.log(`320px Mobile .remediation-grid computed columns: "${gridColumns}"`);
      const columnCount = gridColumns.split(' ').filter(Boolean).length;
      if (columnCount > 1) {
        throw new Error(
          `Mobile 320px remediation-grid is forced into ${columnCount} columns: "${gridColumns}"`,
        );
      }

      const issueDetailOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > 320,
      );
      if (issueDetailOverflow)
        throw new Error('Mobile 320px issue detail view has horizontal overflow');
      await checkAccessibility(page, 'Mobile issue detail');

      // Check visible touch targets on 320px
      const visibleButtonHeights = await page.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll('button:not([hidden])'));
        return buttons
          .filter((b) => b.offsetParent !== null)
          .map((b) => b.getBoundingClientRect().height);
      });
      const minTouchHeight = Math.min(...visibleButtonHeights);
      console.log(`320px Minimum visible button height: ${minTouchHeight}px`);
      if (minTouchHeight < 36) {
        throw new Error(`Visible touch target too small: ${minTouchHeight}px < 36px`);
      }

      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: join(ARTIFACT_DIR, 'dashboard-issue-detail-320px.png'),
        fullPage: true,
      });

      if (consoleErrors.length > 0)
        throw new Error(`Console errors on authenticated mobile: ${consoleErrors}`);
      console.log('✅ Zero console errors on Authenticated 320px Mobile');
      await context.close();
    }

    await browser.close();
    console.log('\n✅ Mocked production browser QA passed');
  } finally {
    console.log('Stopping Next.js production server...');
    if (isWindows) {
      spawn('taskkill', ['/pid', String(server.pid), '/f', '/t']);
    } else {
      server.kill('SIGTERM');
    }
  }
}

runQA().catch((err) => {
  console.error('❌ Browser QA failed:', err);
  process.exit(1);
});
