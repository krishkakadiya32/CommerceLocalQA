'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { apiRequest } from './api-client';
import { AppIcon } from './app-icon';

export interface AuthFlowProps {
  initialMode?: 'signin' | 'signup' | 'forgot' | 'reset';
  onSuccess?: () => void;
}

export function AuthFlow({ initialMode = 'signin', onSuccess }: AuthFlowProps) {
  const router = useRouter();
  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot' | 'reset'>(initialMode);
  const [error, setError] = useState<string | null>(null);
  const [accountMessage, setAccountMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resetCredentials, setResetCredentials] = useState<{
    challengeId: string;
    token: string;
  } | null>(null);
  const submittingRef = useRef(false);

  function formText(form: FormData, field: string): string {
    const value = form.get(field);
    return typeof value === 'string' ? value.trim() : '';
  }

  useEffect(() => {
    const parameters = new URLSearchParams(window.location.search);
    const challengeId = parameters.get('challenge');
    const token = parameters.get('token');
    if (parameters.get('action') === 'reset-password' && challengeId && token) {
      setResetCredentials({ challengeId, token });
      setMode('reset');
    }
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    setAccountMessage(null);

    const form = new FormData(event.currentTarget);
    try {
      if (mode === 'signup') {
        await apiRequest('/v1/auth/signup', {
          method: 'POST',
          body: JSON.stringify({
            email: formText(form, 'email'),
            password: formText(form, 'password'),
            displayName: formText(form, 'displayName'),
          }),
        });
        if (onSuccess) {
          onSuccess();
        } else {
          router.replace('/app');
        }
      } else if (mode === 'signin') {
        await apiRequest('/v1/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            email: formText(form, 'email'),
            password: formText(form, 'password'),
          }),
        });
        if (onSuccess) {
          onSuccess();
        } else {
          router.replace('/app');
        }
      } else if (mode === 'forgot') {
        await apiRequest('/v1/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email: formText(form, 'email') }),
        });
        setAccountMessage(
          'If that email exists in AccessPulse, password reset instructions were sent.',
        );
        setMode('signin');
      } else if (mode === 'reset') {
        if (!resetCredentials) {
          throw new Error('This password reset link is incomplete. Request a new link.');
        }
        const password = formText(form, 'password');
        const confirmPassword = formText(form, 'confirmPassword');
        if (password !== confirmPassword) {
          throw new Error('New passwords do not match.');
        }
        await apiRequest('/v1/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({
            challengeId: resetCredentials.challengeId,
            token: resetCredentials.token,
            password,
            confirmPassword,
          }),
        });
        setAccountMessage('Password updated successfully. You can now sign in.');
        window.history.replaceState({}, '', '/signin');
        setResetCredentials(null);
        setMode('signin');
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Authentication request failed.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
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

      <form onSubmit={(event) => void handleSubmit(event)}>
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

        <button type="submit" disabled={submitting} aria-busy={submitting}>
          {submitting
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
      ) : mode === 'signup' ? (
        <div className="auth-secondary-actions">
          <button className="text-button" type="button" onClick={() => setMode('signin')}>
            Already have an account? Sign in
          </button>
        </div>
      ) : (
        <div className="auth-secondary-actions">
          <button className="text-button" type="button" onClick={() => setMode('signin')}>
            Back to sign in
          </button>
        </div>
      )}
    </section>
  );
}
