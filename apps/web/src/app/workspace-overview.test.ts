import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { WorkspaceOverview } from './workspace-overview';

const empty = {
  sites: { active: 0, unverified: 0 },
  scans: { active: 0, recentFailures: 0, recentPartial: 0 },
  issues: { open: 0, regressed: 0, fixed: 0 },
};
describe('workspace next actions', () => {
  it('does not mistake an unscanned workspace for an accessible website', () => {
    const html = renderToStaticMarkup(createElement(WorkspaceOverview, { data: empty }));
    expect(html).toContain('Add your first website');
    expect(html).not.toContain('No open problems');
  });
  it('turns recorded risks into useful next actions', () => {
    const html = renderToStaticMarkup(
      createElement(WorkspaceOverview, {
        data: {
          sites: { active: 2, unverified: 1 },
          scans: { active: 0, recentFailures: 1, recentPartial: 0 },
          issues: { open: 4, regressed: 2, fixed: 3 },
        },
      }),
    );
    expect(html).toContain('1 website awaiting verification');
    expect(html).toContain('2 problems have returned');
    expect(html).toContain('href="#scans"');
    expect(html).toContain('href="#issues"');
    expect(html).toContain('href="#manual-review"');
    expect(html).not.toContain('All clear');
  });
});
