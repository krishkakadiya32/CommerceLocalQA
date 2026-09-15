import { useRef, useState, type FormEvent } from 'react';

interface Props {
  request: <T>(path: string, options?: RequestInit) => Promise<T>;
  defaultName?: string;
  defaultEmail?: string;
  compact?: boolean;
}

export function SupportForm({
  request,
  defaultName = '',
  defaultEmail = '',
  compact = false,
}: Props) {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busyRef.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setSent(false);
    try {
      await request<{ accepted: true }>('/v1/support', {
        method: 'POST',
        body: JSON.stringify({
          name: data.get('name'),
          email: data.get('email'),
          subject: data.get('subject'),
          message: data.get('message'),
        }),
      });
      form.reset();
      setSent(true);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Your message was not sent. Please try again.',
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <form
      className={compact ? 'support-form support-form-compact' : 'support-form'}
      aria-label="Contact AccessPulse support"
      aria-busy={busy}
      onSubmit={(event) => void submit(event)}
    >
      <div className="support-form-row">
        <label>
          Name
          <input
            name="name"
            defaultValue={defaultName}
            autoComplete="name"
            minLength={2}
            maxLength={100}
            required
          />
        </label>
        <label>
          Email
          <input
            name="email"
            defaultValue={defaultEmail}
            type="email"
            autoComplete="email"
            maxLength={254}
            required
          />
        </label>
      </div>
      <label>
        Subject
        <input
          name="subject"
          minLength={3}
          maxLength={120}
          required
          placeholder="How can we help?"
        />
      </label>
      <label>
        Message
        <textarea
          name="message"
          minLength={20}
          maxLength={5000}
          rows={compact ? 5 : 7}
          required
          placeholder="Tell us what you were trying to do and what happened. Please do not include passwords or secret keys."
        />
      </label>
      <p className="form-hint">
        Never include passwords, verification tokens, payment details, or other secrets.
      </p>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      {sent ? (
        <p className="success-message" role="status">
          Your request was accepted for delivery to AccessPulse support. We’ll reply by email.
        </p>
      ) : null}
      <button type="submit" disabled={busy}>
        {busy ? 'Sending securely…' : 'Send support request'}
      </button>
    </form>
  );
}
