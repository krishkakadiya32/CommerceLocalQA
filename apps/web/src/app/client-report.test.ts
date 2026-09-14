import { describe, expect, it } from 'vitest';
import {
  createClientReport,
  reportFindings,
  reportEvidencePages,
  type ReportScan,
} from './client-report';

const scan: ReportScan = {
  id: 'scan-one',
  siteId: 'site-one',
  status: 'completed',
  createdAt: '2026-09-14T10:00:00Z',
  finishedAt: '2026-09-14T10:01:00Z',
  coverageComplete: true,
  pagesCompleted: 1,
  pagesFailed: 0,
  newIssues: 2,
  fixedIssues: 0,
  regressedIssues: 0,
  _count: { pages: 1, occurrences: 2 },
  pages: [
    {
      id: 'page-one',
      normalizedRoute: '/',
      outcome: 'completed',
      artifacts: [{ id: 'image-one' }],
      occurrences: [
        {
          id: 'a',
          impact: 'minor',
          summary: 'Missing title',
          issue: { id: 'a', axeRuleId: 'document-title', title: 'Title' },
        },
        {
          id: 'b',
          impact: 'critical',
          summary: 'Missing alternative',
          issue: { id: 'b', axeRuleId: 'image-alt', title: 'Alternative' },
        },
      ],
    },
  ],
};
const options = {
  preparedBy: 'Agency',
  clientName: 'Client',
  siteName: 'Store',
  siteOrigin: 'https://store.test',
  notes: '',
};

describe('client report export', () => {
  it('prioritizes severity, groups repeated rule/page findings, and bounds the deliverable', () => {
    const repeated = {
      ...scan,
      pages: Array.from({ length: 20 }, (_, index) => ({
        ...scan.pages[0]!,
        id: `page-${index}`,
        occurrences: [...scan.pages[0]!.occurrences!, scan.pages[0]!.occurrences![1]!],
      })),
    };
    const findings = reportFindings(repeated);
    expect(findings).toHaveLength(10);
    expect(findings[0]?.occurrence.impact).toBe('critical');
    expect(findings[0]?.instances).toBe(2);
    expect(reportEvidencePages(repeated)).toHaveLength(6);
  });

  it('escapes author and website content and refuses external evidence URLs', () => {
    const html = createClientReport(
      scan,
      {
        ...options,
        clientName: '<img src=x onerror=alert(1)>',
        notes: '</p><script>attack()</script>',
      },
      { 'page-one': 'https://storage.test/private?token=secret' },
    );
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('token=secret');
    expect(html).toContain('Screenshot unavailable');
    expect(html).toContain('knowledgeable human');
  });

  it('embeds portable PNGs without signed URLs and labels scan-time lifecycle counts', () => {
    const html = createClientReport(scan, options, {
      'page-one': 'data:image/png;base64,iVBORw0KGgo=',
    });
    expect(html).toContain('src="data:image/png;base64,iVBORw0KGgo="');
    expect(html).toContain('scan-time changes, not current website totals');
    expect(html).toContain('Technical details');
  });

  it('discloses partial coverage and bounded evidence samples and rejects unfinished scans', () => {
    const html = createClientReport(
      { ...scan, coverageComplete: false, _count: { pages: 30, occurrences: 300 } },
      options,
      {},
    );
    expect(html).toContain('Coverage is partial');
    expect(html).toContain('bounded evidence sample');
    expect(() => createClientReport({ ...scan, status: 'running' }, options, {})).toThrow(
      'finished scan',
    );
  });
});
