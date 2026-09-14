import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { ClientReportPanel } from './client-report-panel';

let renderer: ReactTestRenderer | undefined;
afterEach(() => {
  if (renderer) act(() => renderer!.unmount());
  renderer = undefined;
  vi.unstubAllGlobals();
});
const scan = {
  id: 'scan',
  siteId: 'site',
  status: 'completed',
  createdAt: '2026-09-14T10:00:00Z',
  finishedAt: '2026-09-14T10:01:00Z',
  pagesCompleted: 1,
  pagesFailed: 0,
  coverageComplete: true,
  newIssues: 0,
  fixedIssues: 0,
  regressedIssues: 0,
  _count: { pages: 1, occurrences: 0 },
  pages: [
    {
      id: 'page',
      normalizedRoute: '/',
      outcome: 'completed',
      artifacts: [{ id: 'artifact' }],
      occurrences: [],
    },
  ],
};

async function render(activeOrganizationId: string, failImage = false) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const request = vi.fn(async <T>(path: string): Promise<T> => {
    await Promise.resolve();
    if (path.endsWith('/export')) {
      if (failImage) throw new Error('Expired image');
      return { dataUrl: 'data:image/png;base64,iVBORw0KGgo=' } as T;
    }
    if (path === '/v1/auth/session') return { activeOrganizationId } as T;
    return scan as T;
  });
  await act(async () => {
    renderer = create(
      createElement(ClientReportPanel, {
        organizationId: 'org',
        organizationName: 'Agency',
        site: { id: 'site', name: 'Client', origin: 'https://client.test' },
        scans: [scan],
        request: <T>(path: string) => request(path) as Promise<T>,
      }),
    );
    await Promise.resolve();
  });
  return request;
}
async function submit() {
  await act(async () => {
    await (
      renderer!.root.findByType('form').props.onSubmit as (event: {
        preventDefault: () => void;
      }) => Promise<void>
    )({ preventDefault() {} });
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  });
}

it('builds portable evidence only for the confirmed active workspace', async () => {
  const request = await render('org');
  await submit();
  expect(request.mock.calls.map(([path]) => path)).toEqual([
    '/v1/scans/scan',
    '/v1/artifacts/artifact/export',
    '/v1/auth/session',
  ]);
  expect(JSON.stringify(renderer!.root.findByProps({ role: 'status' }).children)).toContain(
    'Report ready',
  );
});
it('discards a report if the active organization changed during export', async () => {
  await render('other-org');
  await submit();
  expect(renderer!.root.findAllByProps({ role: 'status' })).toHaveLength(0);
  expect(renderer!.root.findByProps({ role: 'alert' })).toBeTruthy();
});
it('explicitly marks unavailable images while retaining usable text findings', async () => {
  await render('org', true);
  await submit();
  expect(JSON.stringify(renderer!.root.findByProps({ role: 'status' }).children)).toContain(
    'unavailable',
  );
});
