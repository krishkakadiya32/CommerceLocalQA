'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createClientReport, reportEvidencePages, type ReportScan } from './client-report';

export function ClientReportPanel({
  organizationId,
  organizationName,
  site,
  scans,
  request,
}: {
  organizationId: string;
  organizationName: string;
  site: { id: string; name: string; origin: string };
  scans: Array<{ id: string; status: string; createdAt: string }>;
  request: <T>(path: string, options?: RequestInit) => Promise<T>;
}) {
  const [preparedBy, setPreparedBy] = useState(organizationName);
  const [clientName, setClientName] = useState(site.name);
  const [notes, setNotes] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [report, setReport] = useState<string | null>(null);
  const [missingImages, setMissingImages] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const inFlight = useRef(false);
  useEffect(
    () => () => {
      generation.current += 1;
    },
    [],
  );
  const finished = scans.filter((scan) => ['completed', 'partial'].includes(scan.status));
  const scanId = finished.find((scan) => scan.id === selectedId)?.id ?? finished[0]?.id;

  async function build(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!scanId || inFlight.current) return;
    inFlight.current = true;
    const current = ++generation.current;
    setBusy(true);
    setError(null);
    setReport(null);
    try {
      const scan = await request<ReportScan>(`/v1/scans/${scanId}`);
      if (generation.current !== current) return;
      if (scan.siteId !== site.id || scan.id !== scanId)
        throw new Error('The selected scan does not belong to this website.');
      const screenshots: Record<string, string> = {};
      let missing = 0;
      for (const page of reportEvidencePages(scan)) {
        if (generation.current !== current) return;
        const artifactId = page.artifacts?.[0]?.id;
        if (!artifactId) {
          missing += 1;
          continue;
        }
        try {
          const image = await request<{ dataUrl: string }>(`/v1/artifacts/${artifactId}/export`);
          if (
            !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(image.dataUrl) ||
            image.dataUrl.length > 2_000_100
          )
            throw new Error('Invalid screenshot');
          screenshots[page.id] = image.dataUrl;
        } catch (caught) {
          if (
            caught &&
            typeof caught === 'object' &&
            'status' in caught &&
            [401, 403].includes(Number(caught.status))
          )
            throw caught;
          missing += 1;
        }
      }
      if (generation.current !== current) return;
      const session = await request<{ activeOrganizationId: string | null }>('/v1/auth/session');
      if (generation.current !== current) return;
      if (session.activeOrganizationId !== organizationId)
        throw new Error(
          'Your active workspace changed. Reopen the website and build the report again.',
        );
      setReport(
        createClientReport(
          scan,
          {
            preparedBy: preparedBy.trim(),
            clientName: clientName.trim(),
            siteName: site.name,
            siteOrigin: site.origin,
            notes: notes.trim(),
          },
          screenshots,
        ),
      );
      setMissingImages(missing);
    } catch {
      if (generation.current === current)
        setError('The report could not be prepared. Check your workspace access and try again.');
    } finally {
      if (generation.current === current) {
        setBusy(false);
        inFlight.current = false;
      }
    }
  }

  function preview() {
    if (!report) return;
    const popup = window.open('about:blank', '_blank');
    if (!popup) {
      setError(
        'Allow pop-ups for AccessPulse to preview and save a PDF. You can still download the HTML report.',
      );
      return;
    }
    popup.opener = null;
    popup.document.open();
    popup.document.write(report);
    popup.document.close();
    const toolbar = popup.document.createElement('div');
    toolbar.className = 'print-toolbar';
    const button = popup.document.createElement('button');
    button.textContent = 'Print / Save as PDF';
    button.disabled = true;
    const hint = popup.document.createElement('span');
    hint.textContent = 'Preparing embedded screenshots…';
    toolbar.append(button, hint);
    popup.document.body.prepend(toolbar);
    button.addEventListener('click', () => popup.print());
    const images = Array.from(popup.document.images);
    void Promise.allSettled(images.map((image) => image.decode())).then((results) => {
      if (popup.closed) return;
      const failures = results.filter((result) => result.status === 'rejected').length;
      hint.textContent = failures
        ? `${failures} image(s) could not be displayed. Rebuild before sending.`
        : 'Choose “Save as PDF” in the print dialog. Turn off browser headers and footers.';
      button.disabled = failures > 0;
    });
  }

  function download() {
    if (!report) return;
    const url = URL.createObjectURL(new Blob([report], { type: 'text/html;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `accesspulse-action-plan-${
      site.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, 60) || 'website'
    }.html`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }

  return (
    <section className="client-report-builder" aria-labelledby="client-report-title">
      <div className="client-report-heading">
        <div>
          <p className="eyebrow">From scan to client deliverable</p>
          <h3 id="client-report-title">Create a client action plan</h3>
          <p>
            Turn a finished scan into a branded report with prioritized fixes and embedded
            screenshots.
          </p>
        </div>
        <span className="client-report-format">PDF + HTML</span>
      </div>
      {finished.length === 0 ? (
        <p>
          Complete a scan first, then return here to prepare your client report.{' '}
          <a href="#scans">Go to Scans</a>
        </p>
      ) : (
        <>
          <form
            onSubmit={(event) => void build(event)}
            onChange={() => setReport(null)}
            aria-label="Client report settings"
          >
            <fieldset disabled={busy}>
              <div className="client-report-fields">
                <label>
                  Prepared by
                  <input
                    required
                    maxLength={80}
                    value={preparedBy}
                    onChange={(event) => setPreparedBy(event.target.value)}
                  />
                </label>
                <label>
                  Client name
                  <input
                    required
                    maxLength={80}
                    value={clientName}
                    onChange={(event) => setClientName(event.target.value)}
                  />
                </label>
                <label className="client-report-wide">
                  Source scan
                  <select value={scanId} onChange={(event) => setSelectedId(event.target.value)}>
                    {finished.map((scan) => (
                      <option key={scan.id} value={scan.id}>
                        {new Date(scan.createdAt).toISOString().replace('T', ' ').slice(0, 16)} UTC
                        · {scan.status === 'partial' ? 'Partial coverage' : 'Completed'}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="client-report-wide">
                  Client notes (optional)
                  <textarea
                    rows={3}
                    maxLength={1500}
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    placeholder="Add agreed scope, implementation owners, or observations you personally reviewed."
                  />
                </label>
              </div>
              <button type="submit" disabled={!preparedBy.trim() || !clientName.trim()}>
                {busy ? 'Preparing report and evidence…' : 'Build client report'}
              </button>
            </fieldset>
          </form>
          <p className="client-report-fineprint">
            Includes up to 10 priority problem groups and 6 page screenshots. Review the document
            before sharing. Exported copies contain client data and do not expire with stored
            evidence.
          </p>
        </>
      )}
      {error ? <p role="alert">{error}</p> : null}
      {report ? (
        <div className="client-report-ready">
          <p role="status">
            Report ready.
            {missingImages
              ? ` ${missingImages} page screenshot(s) are unavailable and clearly marked in the report.`
              : ' Available screenshots are embedded.'}
          </p>
          <div className="client-report-actions">
            <button type="button" onClick={preview}>
              Preview / Save as PDF
            </button>
            <button type="button" className="secondary-button" onClick={download}>
              Download HTML report
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
