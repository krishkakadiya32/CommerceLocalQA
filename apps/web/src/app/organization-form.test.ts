import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AccessPulseApp } from './access-pulse-app.js';

const user = { id: 'user-a', email: 'owner@example.test', displayName: 'Owner' };
const organization = { id: 'org-a', name: 'Agency A', slug: 'agency-a' };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Organization creation form', () => {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('creates once, clears safely, and selects the new organization after an async response', async () => {
    let organizationCreated = false;
    let completeCreation!: () => void;
    const creationGate = new Promise<void>((resolve) => {
      completeCreation = resolve;
    });
    const requests: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const requestUrl =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const path = new URL(requestUrl).pathname;
        const method = init?.method ?? 'GET';
        requests.push(`${method} ${path}`);

        if (path === '/v1/auth/session') {
          return jsonResponse({
            user,
            activeOrganizationId: organizationCreated ? organization.id : null,
            organizations: organizationCreated ? [{ role: 'owner', organization }] : [],
          });
        }
        if (path === '/v1/organizations' && method === 'POST') {
          await creationGate;
          organizationCreated = true;
          return jsonResponse(organization, 201);
        }
        if (path === '/v1/dashboard') {
          return jsonResponse({
            organization,
            sites: { active: 0, verified: 0, unverified: 0 },
            scans: { active: 0, recentFailures: 0, recentPartial: 0 },
            issues: { open: 0, regressed: 0, fixed: 0, ignored: 0 },
            sitesWithRegressions: 0,
            recentScans: [],
          });
        }
        if (path === '/v1/sites') return jsonResponse([]);
        if (path.endsWith('/memberships')) return jsonResponse([]);
        if (path === '/v1/billing') {
          return jsonResponse({
            plan: 'free',
            planName: 'Free',
            status: 'free',
            currentPeriodStart: '2026-08-01T00:00:00.000Z',
            currentPeriodEnd: '2026-09-01T00:00:00.000Z',
            cancelAtPeriodEnd: false,
            trialEnd: null,
            hasBillingCustomer: false,
            entitlements: {
              maximumSites: 1,
              maximumScansPerPeriod: 3,
              maximumPages: 5,
              artifactOrganizationQuotaBytes: 1_000_000,
              artifactRetentionDays: 7,
            },
            availablePlans: [],
            usage: {
              sites: 0,
              scansThisPeriod: 0,
              retainedArtifactBytes: 0,
              retainedArtifactCount: 0,
            },
          });
        }
        return jsonResponse({ detail: `Unexpected test request: ${method} ${path}` }, 500);
      }),
    );

    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(createElement(AccessPulseApp));
      for (let attempt = 0; attempt < 5; attempt += 1) await Promise.resolve();
    });

    const organizationForm = renderer.root.findByProps({ 'aria-label': 'Create organization' });
    const nameInput = organizationForm.findByProps({ name: 'name' });
    const changeName = nameInput.props.onChange as (event: { target: { value: string } }) => void;
    act(() => {
      changeName({ target: { value: organization.name } });
    });

    const submit = organizationForm.props.onSubmit as (event: { preventDefault(): void }) => void;
    await act(async () => {
      submit({ preventDefault: vi.fn() });
      submit({ preventDefault: vi.fn() });
      await Promise.resolve();
    });

    expect(requests.filter((request) => request === 'POST /v1/organizations')).toHaveLength(1);
    expect(organizationForm.findByType('button').props.disabled).toBe(true);

    await act(async () => {
      completeCreation();
      await creationGate;
      await Promise.resolve();
      await Promise.resolve();
    });

    const refreshedForm = renderer.root.findByProps({ 'aria-label': 'Create organization' });
    expect(refreshedForm.findByProps({ name: 'name' }).props.value).toBe('');
    expect(refreshedForm.findByType('button').props.disabled).toBe(false);
    expect(renderer.root.findByProps({ id: 'organization-selector' }).props.value).toBe(
      organization.id,
    );
    expect(
      renderer.root
        .findAllByType('option')
        .some((option) => String(option.props.children).includes(organization.name)),
    ).toBe(true);
    expect(renderer.root.findAllByProps({ role: 'alert' })).toHaveLength(0);

    act(() => renderer.unmount());
  });
});
