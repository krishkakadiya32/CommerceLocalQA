import { PRODUCT_DISCLAIMER } from '@accesspulse/shared';
import { issueGuidance } from './issue-guidance';

export interface ReportScan {
  id: string;
  siteId: string;
  status: string;
  createdAt: string;
  finishedAt: string | null;
  coverageComplete: boolean;
  pagesCompleted: number;
  pagesFailed: number;
  newIssues: number;
  fixedIssues: number;
  regressedIssues: number;
  _count: { pages: number; occurrences: number };
  pages: Array<{
    id: string;
    normalizedRoute: string;
    outcome: string;
    artifacts?: Array<{ id: string }>;
    occurrences?: Array<{
      id: string;
      impact: string;
      summary: string;
      stableLocator?: string;
      issue: { id: string; axeRuleId: string; title: string };
    }>;
  }>;
}

export interface ReportOptions {
  preparedBy: string;
  clientName: string;
  siteName: string;
  siteOrigin: string;
  notes: string;
}

export const REPORT_LIMITS = { findings: 10, screenshots: 6 } as const;
const rank: Record<string, number> = { critical: 0, serious: 1, moderate: 2, minor: 3 };

export function reportFindings(scan: ReportScan) {
  const groups = new Map<
    string,
    {
      page: ReportScan['pages'][number];
      occurrence: NonNullable<ReportScan['pages'][number]['occurrences']>[number];
      instances: number;
    }
  >();
  for (const page of scan.pages) {
    for (const occurrence of page.occurrences ?? []) {
      const key = `${page.id}:${occurrence.issue.axeRuleId}`;
      const existing = groups.get(key);
      if (existing) {
        existing.instances += 1;
        if ((rank[occurrence.impact] ?? 4) < (rank[existing.occurrence.impact] ?? 4))
          existing.occurrence = occurrence;
      } else groups.set(key, { page, occurrence, instances: 1 });
    }
  }
  return [...groups.values()]
    .sort((a, b) => (rank[a.occurrence.impact] ?? 4) - (rank[b.occurrence.impact] ?? 4))
    .slice(0, REPORT_LIMITS.findings);
}

export function reportEvidencePages(scan: ReportScan) {
  const prioritized = reportFindings(scan).map(({ page }) => page);
  const pages = [...prioritized, ...scan.pages.filter((page) => page.outcome === 'completed')];
  return [...new Map(pages.map((page) => [page.id, page])).values()].slice(
    0,
    REPORT_LIMITS.screenshots,
  );
}

function escape(value: string | number): string {
  return String(value).replace(/[&<>"']/g, (character) => {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]!;
  });
}

function date(value: string | null): string {
  return value && Number.isFinite(Date.parse(value))
    ? new Date(value).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
    : 'Not recorded';
}

export function createClientReport(
  scan: ReportScan,
  options: ReportOptions,
  screenshots: Record<string, string>,
): string {
  if (!['completed', 'partial'].includes(scan.status))
    throw new Error('A finished scan is required to create a client report.');
  const findings = reportFindings(scan);
  const loadedOccurrences = scan.pages.reduce(
    (total, page) => total + (page.occurrences?.length ?? 0),
    0,
  );
  const sampled =
    loadedOccurrences < scan._count.occurrences || scan.pages.length < scan._count.pages;
  const scope = scan.coverageComplete
    ? 'The automated scan finished within its configured crawl scope.'
    : 'Coverage is partial. Unvisited or failed pages may contain additional problems.';
  const cards = findings
    .map(({ page, occurrence, instances }, index) => {
      const guidance = issueGuidance(occurrence.issue);
      return `<article class="finding">
      <div class="finding-top"><span class="number">${String(index + 1).padStart(2, '0')}</span><span class="severity">${escape(occurrence.impact)} severity</span></div>
      <h3>${escape(guidance.title)}</h3><p class="route">${escape(page.normalizedRoute)}</p>
      <p><strong>What is wrong.</strong> ${escape(guidance.problem)}</p>
      <p><strong>Why it matters.</strong> ${escape(guidance.consequence)}</p>
      <h4>How to fix it</h4><ol>${guidance.steps.map((step) => `<li>${escape(step)}</li>`).join('')}</ol>
      <p class="muted">${instances} recorded instance${instances === 1 ? '' : 's'} in the loaded evidence. This describes the selected scan, not the issue’s current status.</p>
      <details><summary>Technical details</summary><p>Rule: <code>${escape(occurrence.issue.axeRuleId)}</code></p><p>${escape(occurrence.summary)}</p>${occurrence.stableLocator ? `<p>Example locator: <code>${escape(occurrence.stableLocator)}</code></p>` : ''}</details>
    </article>`;
    })
    .join('');
  const evidence = reportEvidencePages(scan)
    .map((page) => {
      const data = screenshots[page.id];
      const image =
        data && data.length <= 2_000_100 && /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(data)
          ? `<img src="${data}" alt="Screenshot of ${escape(page.normalizedRoute)} captured during this scan">`
          : '<p class="missing">Screenshot unavailable for this page. Use the text findings above; no image was substituted.</p>';
      return `<figure>${image}<figcaption>${escape(page.normalizedRoute)} · captured during the selected scan. Viewport context only; individual problem elements are not highlighted.</figcaption></figure>`;
    })
    .join('');

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>${escape(options.clientName)} — Accessibility action plan</title><style>
  *{box-sizing:border-box}body{margin:0;background:#eef1ed;color:#172b23;font:16px/1.6 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}.report{max-width:900px;margin:40px auto;background:#fff;box-shadow:0 8px 40px #13221c12}header{padding:48px;background:#143b2e;color:#fff}.eyebrow{text-transform:uppercase;letter-spacing:.16em;font-size:12px;font-weight:700}header .eyebrow{color:#cee4d8}h1{font-size:44px;line-height:1.1;letter-spacing:-.04em;margin:22px 0}h2{font-size:25px;line-height:1.2;margin:0 0 20px}h3{font-size:22px;line-height:1.3;margin:16px 0 4px}h4{margin:20px 0 8px}p{margin:12px 0}.meta{color:#d8e9df;overflow-wrap:anywhere}.content{padding:40px 48px}section+section{margin-top:40px;padding-top:32px;border-top:1px solid #dce4de}.metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:24px 0}.metrics div{padding:18px;background:#f1f5f1;border-radius:8px}.metrics strong{display:block;font-size:30px;line-height:1.2}.metrics span{font-size:13px;color:#4b6054}.notice{background:#faf4df;border-left:3px solid #a27416;padding:14px 18px}.finding{padding:26px 0;border-top:1px solid #dce4de}.finding-top{display:flex;justify-content:space-between;gap:12px;align-items:center}.number{font-size:14px;color:#50675b}.severity{font-size:12px;text-transform:uppercase;letter-spacing:.06em;background:#edf3ef;padding:4px 10px;border-radius:20px;font-weight:700}.route,code{overflow-wrap:anywhere;word-break:break-word}.route,.muted{color:#506257;font-size:14px}ol{padding-left:22px}li+li{margin-top:8px}details{font-size:13px;background:#f5f7f4;padding:12px 16px;margin-top:16px}summary{cursor:pointer;font-weight:650}figure{margin:24px 0;break-inside:avoid}img{width:100%;height:auto;border:1px solid #dce4de;border-radius:6px}figcaption{font-size:12px;color:#506257;margin-top:8px;overflow-wrap:anywhere}.missing{padding:20px;background:#f5f7f4}.notes{white-space:pre-wrap;overflow-wrap:anywhere}footer{padding:28px 48px;background:#f5f7f4;font-size:12px;color:#506257}.print-toolbar{max-width:900px;margin:20px auto;display:flex;gap:12px;padding:0 16px;align-items:center}.print-toolbar button{background:#143b2e;color:#fff;border:0;padding:12px 20px;border-radius:6px;font:inherit;cursor:pointer}button:disabled{opacity:.5}button:focus-visible,summary:focus-visible{outline:3px solid #b78320;outline-offset:4px}header p{overflow-wrap:anywhere}@media(max-width:600px){.report{margin:0}header,.content,footer{padding:26px 20px}h1{font-size:34px}.metrics{gap:6px}.metrics div{padding:12px 8px}.metrics strong{font-size:24px}}@media print{@page{size:A4;margin:16mm}body{background:#fff;font-size:10pt}.report{margin:0;max-width:none;box-shadow:none}header{padding:24px;-webkit-print-color-adjust:exact;print-color-adjust:exact}h1{font-size:30pt}.content{padding:24px 0}footer{padding:16px}.print-toolbar{display:none!important}.metrics{print-color-adjust:exact}h2,h3,h4{break-after:avoid}.finding{break-inside:avoid}details{display:none}a{color:inherit}}
  </style></head><body><main class="report"><header><p class="eyebrow">${escape(options.preparedBy)} / Client briefing</p><h1>Accessibility<br>action plan.</h1><p>Prepared for ${escape(options.clientName)}</p><p class="meta">${escape(options.siteName)} · ${escape(options.siteOrigin)}<br>Scan finished ${escape(date(scan.finishedAt))}</p></header><div class="content">
  <section aria-labelledby="summary"><p class="eyebrow">01 / What we found</p><h2 id="summary">A practical starting point for remediation</h2><div class="metrics"><div><strong>${scan.pagesCompleted}</strong><span>pages checked</span></div><div><strong>${scan._count.occurrences}</strong><span>recorded problem instances</span></div><div><strong>${scan.pagesFailed}</strong><span>pages that failed</span></div></div><p>${scope} This report covers automated checks of public pages, not a full accessibility assessment.</p><p class="notice">${escape(PRODUCT_DISCLAIMER)}</p><p>${findings.length} priority problem group${findings.length === 1 ? '' : 's'} included below, grouped by page and check and ordered by severity.${sampled ? ' The API returns a bounded evidence sample; additional findings or pages are outside this report.' : ''} Full findings remain in AccessPulse.</p></section>
  ${options.notes.trim() ? `<section><p class="eyebrow">02 / Your reviewer’s context</p><h2>Notes for your team</h2><p class="notes">${escape(options.notes)}</p><p class="muted">These notes were supplied by the report author; they are not automated test results.</p></section>` : ''}
  <section aria-labelledby="priorities"><p class="eyebrow">Remediation / Priorities</p><h2 id="priorities">What to fix first</h2>${cards || '<p>No automated findings are present in the loaded scan evidence. This does not establish accessibility or remove the need for human evaluation.</p>'}</section>
  <section><p class="eyebrow">Evidence / Page context</p><h2>Screenshot evidence</h2><p>Up to ${REPORT_LIMITS.screenshots} priority pages are included. Images are embedded in this document; no temporary access links are required.</p>${evidence || '<p>No page evidence was available.</p>'}</section>
  <section><p class="eyebrow">Next / Agree a fix and verify it</p><h2>From findings to confirmed progress</h2><ol><li><strong>Agree scope.</strong> Choose the highest-impact findings above and assign an owner for each affected template or component.</li><li><strong>Implement and review.</strong> Test the change with a keyboard and relevant assistive technology. Record observations in Human Review.</li><li><strong>Rescan comparable pages.</strong> AccessPulse tracks open, fixed, regressed, and ignored issues. Absence is only used to confirm automated fixes when scan coverage is comparable and complete.</li></ol><p>At this scan’s completion, AccessPulse recorded ${scan.newIssues} new, ${scan.fixedIssues} fixed, and ${scan.regressedIssues} regressed issues. These are scan-time changes, not current website totals.</p><p class="notice"><strong>Human evaluation still required.</strong> Keyboard usability, reading order, meaningful alternatives, and task completion need knowledgeable human assessment. This document does not claim those checks were performed.</p></section>
  </div><footer>Prepared by ${escape(options.preparedBy)} using AccessPulse. Share this exported copy only with your intended client; it contains website findings and may contain page content. Exported copies do not expire when stored evidence expires.<br>Source scan: ${escape(scan.id)} · scan started ${escape(date(scan.createdAt))}</footer></main></body></html>`;
}
