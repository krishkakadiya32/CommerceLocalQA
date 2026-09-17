import type { Metadata } from 'next';
import Link from 'next/link';
import { AppIcon } from '../app-icon';
import { PublicPageLayout } from '../public-shell';

export const metadata: Metadata = {
  title: 'Product Tour | AccessPulse',
  description:
    'Explore AccessPulse features: website management, ownership verification, automated scanning, issue tracking, and human review workflows.',
};

export default function ProductPage() {
  return (
    <PublicPageLayout>
      {/* Hero Section */}
      <section className="public-hero" aria-labelledby="product-hero-title">
        <div className="public-hero-content">
          <p className="eyebrow">
            <span aria-hidden="true" /> Accessibility monitoring without the noise
          </p>
          <h1 id="product-hero-title">
            From noisy test output to <em>work teams can actually finish.</em>
          </h1>
          <p className="public-hero-lede">
            AccessPulse separates the decision from the implementation detail. Stakeholders see what
            matters, developers get the exact code and screenshot evidence, and teams keep one
            shared record of what changed.
          </p>
          <div className="public-hero-actions">
            <Link className="primary-button button-link" href="/signup">
              Create free workspace <span aria-hidden="true">→</span>
            </Link>
            <Link className="secondary-button button-link" href="/workflow">
              Explore 4-step workflow
            </Link>
          </div>
        </div>
      </section>

      {/* Product Overview */}
      <section
        className="marketing-section marketing-product"
        id="overview"
        aria-labelledby="overview-title"
      >
        <div className="marketing-section-heading">
          <p className="eyebrow">Purpose-built for accessibility teams</p>
          <h2 id="overview-title">A complete accessibility monitoring platform</h2>
          <p>
            AccessPulse is a multi-tenant SaaS that helps teams continuously monitor websites for
            accessibility issues, prioritize fixes, track progress, and demonstrate improvement over
            time—all while making clear that automated testing requires human expertise for complete
            assessment.
          </p>
        </div>
      </section>

      {/* Core Features */}
      <section className="marketing-section" id="features" aria-labelledby="features-title">
        <div className="marketing-section-heading">
          <p className="eyebrow">How AccessPulse works</p>
          <h2 id="features-title">Core product capabilities</h2>
          <p>
            Built for teams that need to move beyond automated reports to actual accessibility
            improvement.
          </p>
        </div>

        <div className="marketing-feature-grid">
          {/* Website Management */}
          <article className="marketing-feature marketing-feature-primary">
            <span className="marketing-feature-icon">
              <AppIcon name="sites" />
            </span>
            <p className="eyebrow">Website management</p>
            <h3>Add, verify, and monitor your websites in one workspace</h3>
            <p>
              Manage multiple websites from a single dashboard. Each site gets its own verification
              state, scan history, and issue tracking—all isolated to your organization.
            </p>
          </article>

          {/* Ownership Verification */}
          <article className="marketing-feature">
            <span className="marketing-feature-icon">
              <AppIcon name="shield" />
            </span>
            <p className="eyebrow">Verified ownership</p>
            <h3>Prove you own each website before we scan</h3>
            <p>
              We use a secure meta-tag verification process that ensures you authorize every scan.
              No unauthorized access, no security risks—just proven ownership and safe scanning.
            </p>
          </article>

          {/* Automated Scanning */}
          <article className="marketing-feature">
            <span className="marketing-feature-icon">
              <AppIcon name="scans" />
            </span>
            <p className="eyebrow">Automated scanning</p>
            <h3>Bounded, safe crawls with axe-core</h3>
            <p>
              Our scanner respects same-origin rules, SSRF protection, and configurable budgets. We
              capture one screenshot per page and run axe-core to detect automatically findable
              issues—never submitting forms or using customer credentials.
            </p>
          </article>

          {/* Issue Prioritization */}
          <article className="marketing-feature">
            <span className="marketing-feature-icon">
              <AppIcon name="issues" />
            </span>
            <p className="eyebrow">Prioritized issues</p>
            <h3>Focus on what matters most</h3>
            <p>
              Issues are automatically ranked by impact (critical to minor) and frequency so your
              team fixes the barriers that affect the most users first. No more noise—clear
              prioritization for efficient remediation.
            </p>
          </article>

          {/* Evidence */}
          <article className="marketing-feature">
            <span className="marketing-feature-icon">
              <AppIcon name="evidence" />
            </span>
            <p className="eyebrow">Reproducible evidence</p>
            <h3>Screenshots and DOM snippets for every issue</h3>
            <p>
              Developers get exactly what they need to reproduce and fix issues: fixed-viewport
              screenshots, HTML snippets, and clear summaries. No guesswork, no back-and-forth.
            </p>
          </article>

          {/* Remediation Guidance */}
          <article className="marketing-feature">
            <span className="marketing-feature-icon">
              <AppIcon name="check" />
            </span>
            <p className="eyebrow">Fix guidance</p>
            <h3>Clear instructions for every issue</h3>
            <p>
              Each issue includes plain-language explanations, step-by-step fix instructions, and
              technical details when needed. Teams know exactly what to do without opening a
              separate ticket for clarification.
            </p>
          </article>
        </div>
      </section>

      {/* Issue Lifecycle */}
      <section className="marketing-section" id="lifecycle" aria-labelledby="lifecycle-title">
        <div className="marketing-section-heading">
          <p className="eyebrow">Track progress over time</p>
          <h2 id="lifecycle-title">Issue lifecycle tracking</h2>
          <p>
            Know what's new, what's fixed, what came back, and what's been intentionally set aside.
          </p>
        </div>

        <div className="lifecycle-demo" aria-label="Issue lifecycle example">
          <div className="lifecycle-stage">
            <span className="status status-open">Open</span>
            <span>First detected in scan</span>
          </div>
          <div className="lifecycle-stage">
            <span className="status status-fixed">Fixed</span>
            <span>Issue resolved in rescan</span>
          </div>
          <div className="lifecycle-stage">
            <span className="status status-regressed">Regressed</span>
            <span>Issue reappeared in later scan</span>
          </div>
          <div className="lifecycle-stage">
            <span className="status status-ignored">Ignored</span>
            <span>Intentionally removed from workflow</span>
          </div>
        </div>

        <p className="lifecycle-note">
          Only comparable scans (same scope, same tool versions) can produce fixed or regressed
          transitions—preventing false confidence from partial or incompatible scans.
        </p>
      </section>

      {/* Human Review & Reports */}
      <section
        className="marketing-section"
        id="human-review-reports"
        aria-labelledby="human-review-title"
      >
        <div className="marketing-section-heading">
          <p className="eyebrow">Beyond automation</p>
          <h2 id="human-review-title">Human review and reporting</h2>
          <p>
            Automation finds issues; humans judge usability. AccessPulse makes both workflows clear
            and connected.
          </p>
        </div>

        <div className="marketing-feature-grid">
          {/* Human Review */}
          <article className="marketing-feature marketing-feature-primary">
            <span className="marketing-feature-icon">
              <AppIcon name="review" />
            </span>
            <p className="eyebrow">Human review</p>
            <h3>Checks automation cannot perform</h3>
            <p>
              Document manual checks for keyboard navigation, screen-reader usability, focus order,
              and task completion—all in the same workflow as automated findings.
            </p>
          </article>

          {/* Reports */}
          <article className="marketing-feature">
            <span className="marketing-feature-icon">
              <AppIcon name="billing" />
            </span>
            <p className="eyebrow">Client-ready reports</p>
            <h3>Generate professional progress reports</h3>
            <p>
              Create executive summaries that show issue trends, fix rates, and next steps. Perfect
              for stakeholders who need to understand progress without technical details.
            </p>
          </article>

          {/* Team Workflows */}
          <article className="marketing-feature">
            <span className="marketing-feature-icon">
              <AppIcon name="team" />
            </span>
            <p className="eyebrow">Team collaboration</p>
            <h3>Work together with role-based access</h3>
            <p>
              Invite team members, assign roles (owner/admin/member), and maintain clear audit
              trails. Every workspace is isolated for security and privacy.
            </p>
          </article>
        </div>
      </section>

      {/* Trust & Security */}
      <section className="marketing-section trust-section" aria-labelledby="security-title">
        <div className="marketing-section-heading">
          <p className="eyebrow">Engineered for trust</p>
          <h2 id="security-title">Security and privacy by design</h2>
        </div>

        <div className="trust-grid">
          <article>
            <AppIcon name="shield" />
            <h3>Safe scanning</h3>
            <p>
              SSRF protection, same-origin rules, DNS validation, and bounded crawling prevent
              unauthorized access and keep scans within safe limits.
            </p>
          </article>
          <article>
            <AppIcon name="evidence" />
            <h3>Private evidence</h3>
            <p>
              Screenshots and evidence are stored in private storage with time-limited access
              URLs—no public exposure of your users' data.
            </p>
          </article>
          <article>
            <AppIcon name="team" />
            <h3>Tenant isolation</h3>
            <p>
              Organization-scoped queries and membership checks ensure data never leaks between
              workspaces. Each customer gets a completely isolated environment.
            </p>
          </article>
          <article>
            <AppIcon name="review" />
            <h3>Clear limitations</h3>
            <p>
              We never claim automated testing finds every issue or provides compliance
              certification. Clear disclaimers ensure proper expectations.
            </p>
          </article>
        </div>
      </section>

      {/* Final CTA */}
      <section className="marketing-final-cta" aria-labelledby="tour-cta-title">
        <div>
          <p className="eyebrow">Ready to upgrade your workflow?</p>
          <h2 id="tour-cta-title">Start monitoring your website today.</h2>
          <p>Create a workspace and start with the free plan—no payment details required.</p>
        </div>
        <div className="marketing-final-actions">
          <Link className="primary-button button-link" href="/signup">
            Create your workspace <span aria-hidden="true">→</span>
          </Link>
          <Link className="text-button" href="/signin">
            Already have an account? Sign in
          </Link>
        </div>
      </section>
    </PublicPageLayout>
  );
}
