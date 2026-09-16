import type { ReactNode } from 'react';

export type IconName =
  | 'overview'
  | 'sites'
  | 'scans'
  | 'issues'
  | 'review'
  | 'evidence'
  | 'billing'
  | 'organization'
  | 'shield'
  | 'mail'
  | 'check'
  | 'warning'
  | 'team';

export function AppIcon({ name }: { name: IconName }) {
  const paths: Record<IconName, ReactNode> = {
    overview: <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />,
    sites: <path d="M4 5.5h16v13H4zM8 2.5v3M16 2.5v3M4 9.5h16" />,
    scans: <path d="M4 12a8 8 0 1 0 16 0M12 4v8l5 3" />,
    issues: <path d="M12 3 2.8 20h18.4L12 3Zm0 6v5m0 3.1v.1" />,
    review: <path d="M5 3h14v18H5zM8 8l2 2 5-5M8 15h8" />,
    evidence: <path d="M4 4h16v16H4zM7 15l3-3 2 2 3-4 2 3M8 8h.1" />,
    billing: <path d="M3 6h18v12H3zM3 10h18M7 15h4" />,
    organization: <path d="M4 20v-8h6v8m4 0V4h6v16M7 9V4h4" />,
    shield: <path d="M12 2 4 5v6c0 5 3.4 8.7 8 11 4.6-2.3 8-6 8-11V5l-8-3Zm-3 9 2 2 4-4" />,
    mail: <path d="M3 5h18v14H3zM3 7l9 7 9-7" />,
    check: <path d="m5 12 4 4L19 6" />,
    warning: <path d="M12 3 2.8 20h18.4L12 3Zm0 6v5m0 3.1v.1" />,
    team: (
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm14 10v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    ),
  };
  return (
    <svg className="app-icon" viewBox="0 0 24 24" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}
