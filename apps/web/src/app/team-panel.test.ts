import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { TeamPanel } from './team-panel';

const owner = {
  id: 'owner-membership',
  role: 'owner',
  user: { id: 'owner', email: 'owner@example.test', displayName: 'Owner' },
};
const member = {
  id: 'member-membership',
  role: 'member',
  user: { id: 'member', email: 'member@example.test', displayName: 'Member' },
};
let renderer: ReactTestRenderer | undefined;
afterEach(() => {
  if (renderer) act(() => renderer!.unmount());
  renderer = undefined;
  vi.unstubAllGlobals();
});

async function render(role: 'owner' | 'admin' | 'member', fail = false, currentUserId = 'owner') {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  let members = [owner, member];
  const calls: Array<{ path: string; options: RequestInit | undefined }> = [];
  const changed = vi.fn(() => Promise.resolve());
  const request = async <T>(path: string, options?: RequestInit): Promise<T> => {
    await Promise.resolve();
    calls.push({ path, options });
    if (fail) throw new Error('Could not load');
    if (options?.method === 'DELETE') members = [owner];
    return members as T;
  };
  await act(async () => {
    renderer = create(
      createElement(TeamPanel, {
        organizationId: 'org-a',
        role,
        currentUserId,
        request,
        onMembershipChange: changed,
      }),
    );
    await Promise.resolve();
  });
  return { calls, changed };
}

it('keeps read-only membership honest and hides management actions', async () => {
  await render('member');
  expect(renderer!.root.findAllByType('button')).toHaveLength(0);
  expect(renderer!.root.findAllByType('li')).toHaveLength(2);
});

it('protects the final owner and does not let administrators grant ownership', async () => {
  await render('admin');
  const ownerRow = renderer!.root.findAllByType('li')[0]!;
  expect(ownerRow.findAllByType('button')).toHaveLength(0);
  expect(renderer!.root.findAllByProps({ value: 'owner' })).toHaveLength(0);
  expect(renderer!.root.findByProps({ 'aria-label': 'Add team member' })).toBeTruthy();
});

it('requires an explicit removal action and refreshes the scoped membership list', async () => {
  const { calls, changed } = await render('owner');
  const addForm = renderer!.root.findByProps({ 'aria-label': 'Add team member' });
  expect(addForm.findAllByProps({ value: 'owner' })).toHaveLength(0);
  const confirmation = renderer!.root.findByType('details');
  expect(confirmation.props.open).toBeUndefined();
  const remove = confirmation.findByType('button').props.onClick as () => void;
  await act(async () => {
    remove();
    await Promise.resolve();
  });
  expect(calls.find(({ options }) => options?.method === 'DELETE')).toEqual({
    path: '/v1/organizations/org-a/memberships/member-membership',
    options: { method: 'DELETE' },
  });
  expect(renderer!.root.findAllByType('li')).toHaveLength(1);
  expect(changed).toHaveBeenCalledTimes(1);
});

it('shows a load failure instead of pretending that the team is empty', async () => {
  await render('member', true);
  expect(renderer!.root.findByProps({ className: 'form-error' }).children[0]).toContain(
    "couldn't load your team",
  );
  expect(renderer!.root.findByProps({ role: 'alert' }).findByType('button')).toBeTruthy();
  expect(renderer!.root.findAllByType('li')).toHaveLength(0);
});

it('refreshes the session without rereading a team after removing its own access', async () => {
  const { calls, changed } = await render('admin', false, 'member');
  const remove = renderer!.root.findByType('details').findByType('button').props
    .onClick as () => void;
  await act(async () => {
    remove();
    await Promise.resolve();
  });
  expect(calls).toHaveLength(2);
  expect(calls[1]?.options?.method).toBe('DELETE');
  expect(changed).toHaveBeenCalledTimes(1);
  expect(renderer!.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
});
