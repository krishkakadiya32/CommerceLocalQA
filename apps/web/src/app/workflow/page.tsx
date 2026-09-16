import type { Metadata } from 'next';
import Link from 'next/link';
import { AppIcon } from '../app-icon';
import { PublicPageLayout } from '../public-shell';

export const metadata: Metadata = {
  title: 'Monitoring Workflow | AccessPulse',
  description:
    'Understand the 4-step AccessPulse workflow: Add website, verify domain ownership, scan safely with same-origin checks, and remediate with verifiable rescans.',
};

export default function WorkflowPage() {
  return (
    <PublicPageLayout>
      <section className="public-hero" aria-labelledby="workflow-hero-title">
        <p className="eyebrow">
          <span aria-hidden="true" /> Systematic accessibility progress
        </p>
        <h1 id="workflow-hero-title">
          A direct path from <em>website to verified progress.</em>
        </h1>
        <p className="public-hero-lede">
          No specialist vocabulary is required to get started. The AccessPulse workflow guides teams
          step-by-step through ownership verification, automated bounded scanning, priority triage,
          and human verification.
        </p>
        <div className="public-hero-actions">
          <Link className="primary-button button-link" href="/signup">
            Start the workflow <span aria-hidden="true">→</span>
          </Link>
          <Link className="secondary-button button-link" href="/reports">
            View sample client reports
          </Link>
        </div>
      </section>

      <section className="marketing-section marketing-workflow" aria-labelledby="steps-title">
        <div className="marketing-section-heading marketing-section-heading-light">
          <p className="eyebrow">The 4-step cycle</p>
          <h2 id="steps-title">How AccessPulse works in your daily routine</h2>
          <p>
            Continuous accessibility requires clarity and consistency. Here is how your team moves
            from setup to confident reporting.
          </p>
        </div>

        <ol className="marketing-steps">
          <li>
            <span>01</span>
            <div>
              <AppIcon name="sites" />
              <h3>Add your website origin</h3>
              <p>
                Enter one public website origin and assign an internal name for your organization
                workspace.
              </p>
            </div>
          </li>
          <li>
            <span>02</span>
            <div>
              <AppIcon name="shield" />
              <h3>Verify domain ownership</h3>
              <p>
                Add one secure verification meta tag so only authorized teams can initiate crawling
                and scans.
              </p>
            </div>
          </li>
          <li>
            <span>03</span>
            <div>
              <AppIcon name="scans" />
              <h3>Scan safely &amp; capture evidence</h3>
              <p>
                Our bounded scanner crawls same-origin public URLs, runs axe-core tests, and
                captures full-resolution screenshots.
              </p>
            </div>
          </li>
          <li>
            <span>04</span>
            <div>
              <AppIcon name="issues" />
              <h3>Fix, verify human checks, &amp; rescan</h3>
              <p>
                Follow practical code guidance, log manual screen-reader reviews, and trigger a
                rescan to verify fixes and detect regressions.
              </p>
            </div>
          </li>
        </ol>
      </section>

      <section className="marketing-section trust-section" aria-labelledby="workflow-details-title">
        <div className="marketing-section-heading">
          <p className="eyebrow">Controlled boundaries</p>
          <h2 id="workflow-details-title">Why teams trust the AccessPulse scanner</h2>
        </div>
        <div className="trust-grid">
          <article>
            <AppIcon name="shield" />
            <h3>SSRF Protection</h3>
            <p>
              Scanning engines strictly prohibit private RFC1918 addresses, cloud metadata IPs, and
              internal hostnames.
            </p>
          </article>
          <article>
            <AppIcon name="scans" />
            <h3>Polite Concurrency</h3>
            <p>
              Rate limits and crawl boundaries respect host resources without hammering production
              servers.
            </p>
          </article>
          <article>
            <AppIcon name="evidence" />
            <h3>Private Artifacts</h3>
            <p>
              Screenshots are kept in private object storage and accessed through short-lived signed
              URLs.
            </p>
          </article>
          <article>
            <AppIcon name="review" />
            <h3>Human-in-the-loop</h3>
            <p>
              Clear audit trails ensure non-automatable criteria (focus order, alt-text quality)
              receive human sign-off.
            </p>
          </article>
        </div>
      </section>

      <section className="marketing-final-cta" aria-labelledby="workflow-cta-title">
        <div>
          <p className="eyebrow">Ready to scan your first site?</p>
          <h2 id="workflow-cta-title">Take control of your accessibility today.</h2>
          <p>Follow the guided setup from website ownership to your first bounded scan.</p>
        </div>
        <div className="marketing-final-actions">
          <Link className="primary-button button-link" href="/signup">
            Create free workspace <span aria-hidden="true">→</span>
          </Link>
          <Link className="text-button" href="/signin">
            Already have an account? Sign in
          </Link>
        </div>
      </section>
    </PublicPageLayout>
  );
}
