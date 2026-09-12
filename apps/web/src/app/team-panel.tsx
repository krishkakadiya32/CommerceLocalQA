import { useEffect, useRef, useState, type FormEvent } from 'react';

type Role = 'owner' | 'admin' | 'member';
interface Member {
  id: string;
  role: Role;
  user: { id: string; email: string; displayName: string | null };
}
interface Props {
  organizationId: string;
  role: Role;
  currentUserId?: string;
  request: <T>(path: string, options?: RequestInit) => Promise<T>;
  onMembershipChange: () => Promise<void>;
}

export function TeamPanel({
  organizationId,
  role,
  currentUserId,
  request,
  onMembershipChange,
}: Props) {
  const path = `/v1/organizations/${organizationId}/memberships`;
  const [members, setMembers] = useState<Member[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const canManage = role === 'owner' || role === 'admin';

  useEffect(() => {
    let current = true;
    void request<Member[]>(path)
      .then((next) => {
        if (current) setMembers(next);
      })
      .catch(() => {
        if (current) setError('Team members could not be loaded. Refresh this page to try again.');
      });
    return () => {
      current = false;
    };
  }, [path, request]);

  async function change(
    method: string,
    suffix: string,
    body: unknown,
    success: string,
  ): Promise<boolean> {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await request(`${path}${suffix}`, {
        method,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const removedSelf =
        method === 'DELETE' &&
        members?.some((member) => `/${member.id}` === suffix && member.user.id === currentUserId);
      // Refresh authorization even when the follow-up list request fails after a successful write.
      await onMembershipChange();
      if (!removedSelf) setMembers(await request<Member[]>(path));
      setMessage(success);
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The team change could not be saved.');
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function add(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    if (
      await change(
        'POST',
        '',
        { email: data.get('email'), role: data.get('role') },
        'Team member added.',
      )
    )
      form.reset();
  }

  return (
    <section className="team-panel" aria-labelledby="team-title" aria-busy={busy}>
      <h2 id="team-title">Team access</h2>
      <p>
        Owners manage ownership and data deletion. Administrators manage websites and scans. Members
        can view results and record human checks.
      </p>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      {message ? <p role="status">{message}</p> : null}
      {members ? (
        <ul className="team-list">
          {members.map((member) => {
            const finalOwner =
              member.role === 'owner' &&
              members.filter(({ role }) => role === 'owner').length === 1;
            const editable =
              canManage && !(role === 'admin' && member.role === 'owner') && !finalOwner;
            return (
              <li key={member.id}>
                <div>
                  <strong>{member.user.displayName ?? member.user.email}</strong>
                  {member.user.displayName ? <span>{member.user.email}</span> : null}
                  <span>
                    {member.role === 'owner'
                      ? 'Owner'
                      : member.role === 'admin'
                        ? 'Administrator'
                        : 'Member'}
                    {finalOwner ? ' · at least one owner must remain' : ''}
                  </span>
                </div>
                {editable ? (
                  <div className="team-member-actions">
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        const data = new FormData(event.currentTarget);
                        void change(
                          'PATCH',
                          `/${member.id}`,
                          { role: data.get('role') },
                          'Role updated.',
                        );
                      }}
                    >
                      <label>
                        Role for {member.user.email}
                        <select
                          key={member.role}
                          name="role"
                          defaultValue={member.role}
                          disabled={busy}
                        >
                          <option value="member">Member</option>
                          <option value="admin">Administrator</option>
                          {role === 'owner' ? <option value="owner">Owner</option> : null}
                        </select>
                      </label>
                      <button type="submit" className="secondary-button" disabled={busy}>
                        Save role
                      </button>
                    </form>
                    <details>
                      <summary>Remove access for {member.user.email}</summary>
                      <p>
                        This person will lose access to this organization. Their account and other
                        organizations will remain.
                      </p>
                      <button
                        type="button"
                        className="danger-button"
                        disabled={busy}
                        onClick={() =>
                          void change('DELETE', `/${member.id}`, undefined, 'Team access removed.')
                        }
                      >
                        Remove team access
                      </button>
                    </details>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : !error ? (
        <p role="status">Loading team…</p>
      ) : null}
      {canManage ? (
        <form
          className="team-add-form"
          aria-label="Add team member"
          onSubmit={(event) => void add(event)}
        >
          <h3>Add a team member</h3>
          <p>
            They must already have an AccessPulse account. This grants access immediately; no
            invitation email is sent.
          </p>
          <label>
            Account email
            <input
              name="email"
              type="email"
              required
              autoComplete="off"
              maxLength={254}
              disabled={busy}
            />
          </label>
          <label>
            Access level
            <select name="role" defaultValue="member" disabled={busy}>
              <option value="member">Member</option>
              <option value="admin">Administrator</option>
              {role === 'owner' ? <option value="owner">Owner</option> : null}
            </select>
          </label>
          <button type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Add team member'}
          </button>
        </form>
      ) : null}
    </section>
  );
}
