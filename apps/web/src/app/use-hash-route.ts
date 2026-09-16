'use client';

import { useCallback, useEffect, useState } from 'react';

export const workspaceRoutes = {
  overview: 'Overview',
  sites: 'Websites',
  scans: 'Scans',
  issues: 'Issues',
  'manual-review': 'Human Review',
  evidence: 'Evidence',
  billing: 'Billing',
  organization: 'Team & organization',
} as const;

export type WorkspaceRoute = keyof typeof workspaceRoutes;
export type AppRoute =
  | WorkspaceRoute
  | 'profile'
  | 'email-password'
  | 'security'
  | 'sessions'
  | 'support'
  | 'site-overview'
  | 'site-settings';

function parseHash(hash: string): AppRoute | null {
  const value = hash.slice(1);
  if (!value) return 'overview';
  if (Object.hasOwn(workspaceRoutes, value)) return value as WorkspaceRoute;
  if (
    [
      'profile',
      'email-password',
      'security',
      'sessions',
      'support',
      'site-overview',
      'site-settings',
    ].includes(value)
  )
    return value as AppRoute;
  // Skip links and other in-page anchors must not switch the current view.
  return null;
}

export function useHashRoute() {
  // Read the hash after hydration so server and initial client markup agree.
  const [route, setRoute] = useState<AppRoute>('overview');
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const synchronize = () => {
      const next = parseHash(window.location.hash);
      if (next) {
        setRoute(next);
        if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
          window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
        }
      }
    };
    synchronize();
    window.addEventListener('hashchange', synchronize);
    window.addEventListener('popstate', synchronize);
    return () => {
      window.removeEventListener('hashchange', synchronize);
      window.removeEventListener('popstate', synchronize);
    };
  }, []);

  const navigate = useCallback((next: AppRoute) => {
    setRoute(next);
    if (typeof window !== 'undefined' && window.location.hash !== `#${next}`)
      window.location.hash = next;
  }, []);

  return { route, navigate };
}
