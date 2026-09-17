import type { Metadata } from 'next';
import Link from 'next/link';
import { AppIcon } from '../app-icon';
import { PublicPageLayout } from '../public-shell';

export const metadata: Metadata = {
  title: 'Monitoring Workflow | AccessPulse',
  description:
    'Understand the AccessPulse workflow: Add website, verify ownership, scan safely, review issues, fix, verify with human checks, rescan, track progress, and generate reports.',
};

export default function WorkflowPage() {
  return (
    <PublicPageLayout>
      <section className="public-hero" aria-labelledby="workflow-hero-title">
        <div className="public-hero-content">
          <p className="eyebrow">
            <span aria-hidden="true" /> Systematic accessibility progress
          </p>
          <h1 id="workflow-hero-title">
            A clear path from <em>website to verified progress.</em>
          </h1>
          <p className="public-hero-lede">
            No specialist vocabulary is required to get started. The AccessPulse workflow guides
            teams step-by-step through ownership verification, automated scanning, issue tracking,
            human review, and progress reporting.
          </p>
          <div className="public-hero-actions">
            <Link className="primary-button button-link" href="/signup">
              Start the workflow <span aria-hidden="true">→</span>
            </Link>
            <Link className="secondary-button button-link" href="/reports">
              View sample reports
            </Link>
          </div>
        </div>
      </section>

      <section className="marketing-section marketing-workflow" aria-labelledby="workflow-title">
        <div className="marketing-section-heading">
          <p className="eyebrow">How AccessPulse works</p>
          <h2 id="workflow-title">The continuous accessibility cycle</h2>
          <p>
            Accessibility is ongoing work, not a one-time check. Here’s how teams move from setup to
            continuous improvement with clear visibility at every step.
          </p>
        </div>

        <div className="marketing-workflow-cycle">
          {/* Step 1: Add Website */}
          <div className="marketing-workflow-step">
            <div className="marketing-workflow-step-number">01</div>
            <div className="marketing-workflow-step-content">
              <AppIcon name="sites" />
              <div>
                <h3>Add your website</h3>
                <p>
                  Enter your public website URL and give it a name in your workspace. We store only
                  the origin and display name—never credentials or sensitive data.
                </p>
              </div>
            </div>
          </div>

          {/* Step 2: Verify Ownership */}
          <div className="marketing-workflow-step">
            <div className="marketing-workflow-step-number">02</div>
            <div className="marketing-workflow-step-content">
              <AppIcon name="shield" />
              <div>
                <h3>Verify domain ownership</h3>
                <p>
                  Add a unique, time-limited meta tag to your website’s HTML head to prove you own
                  the domain. This prevents unauthorized scanning and ensures only your team can
                  initiate checks.
                </p>
              </div>
            </div>
          </div>

          {/* Step 3: Scan Safely */}
          <div className="marketing-workflow-step">
            <div className="marketing-workflow-step-number">03</div>
            <div className="marketing-workflow-step-content">
              <AppIcon name="scans" />
              <div>
                <h3>Run a bounded scan</h3>
                <p>
                  Our scanner safely crawls same-origin public pages, respects SSRF protection and
                  crawl limits, runs axe-core tests, and captures screenshot evidence—never
                  submitting forms or using credentials.
                </p>
              </div>
            </div>
          </div>

          {/* Step 4: Review Issues */}
          <div className="marketing-workflow-step">
            <div className="marketing-workflow-step-number">04</div>
            <div className="marketing-workflow-step-content">
              <AppIcon name="issues" />
              <div>
                <h3>Review prioritized issues</h3>
                <p>
                  Issues are automatically ranked by impact and frequency so you see what matters
                  most first. Each issue includes clear explanations, fix guidance, and reproducible
                  evidence.
                </p>
              </div>
            </div>
          </div>

          {/* Step 5: Fix & Verify */}
          <div className="marketing-workflow-step">
            <div className="marketing-workflow-step-number">05</div>
            <div className="marketing-workflow-step-content">
              <AppIcon name="check" />
              <div>
                <h3>Fix and verify</h3>
                <p>
                  Implement fixes using our guidance, then mark issues as fixed. AccessPulse tracks
                  whether issues stay fixed or regress in future scans—helping you distinguish real
                  progress from temporary changes.
                </p>
              </div>
            </div>
          </div>

          {/* Step 6: Human Review */}
          <div className="marketing-workflow-step">
            <div className="marketing-workflow-step-number">06</div>
            <div className="marketing-workflow-step-content">
              <AppIcon name="review" />
              <div>
                <h3>Add human judgment</h3>
                <p>
                  Automation finds issues; humans judge usability. Document checks for keyboard
                  navigation, screen-reader experience, focus order, and task completion—all in the
                  same workflow.
                </p>
              </div>
            </div>
          </div>

          {/* Step 7: Rescan & Track */}
          <div className="marketing-workflow-step">
            <div className="marketing-workflow-step-number">07</div>
            <div className="marketing-workflow-step-content">
              <AppIcon name="scans" />
              <div>
                <h3>Rescan and track progress</h3>
                <p>
                  Schedule regular rescans to verify fixes, detect regressions, and measure
                  improvement over time. Clear dashboards show what’s improved, what’s unchanged,
                  and what needs attention.
                </p>
              </div>
            </div>
          </div>

          {/* Step 8: Report */}
          <div className="marketing-workflow-step">
            <div className="marketing-workflow-step-number">08</div>
            <div className="marketing-workflow-step-content">
              <AppIcon name="billing" />
              <div>
                <h3>Generate progress reports</h3>
                <p>
                  Create executive summaries that show issue trends, fix rates, and next steps for
                  stakeholders. Perfect for demonstrating compliance efforts and planning future
                  work.
                </p>
              </div>
            </div>
          </div>
        </div>

        <p className="marketing-workflow-note">
          This cycle repeats as part of your ongoing accessibility practice. Each scan builds on the
          last, creating a clear record of your team’s dedication to inclusive design.
        </p>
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
