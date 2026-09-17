import type { Metadata } from 'next';
import Link from 'next/link';
import { AppIcon } from '../app-icon';
import { PublicPageLayout } from '../public-shell';

export const metadata: Metadata = {
  title: 'Client Reports & Action Plans | AccessPulse',
  description:
    'Generate client-ready accessibility action plans with plain-language priorities, embedded screenshots, scan coverage stats, and downloadable formats.',
};

export default function ReportsPage() {
  return (
    <PublicPageLayout>
      <section className="public-hero" aria-labelledby="reports-hero-title">
        <p className="eyebrow">
          <span aria-hidden="true" /> Stakeholder &amp; Client Communication
        </p>
        <h1 id="reports-hero-title">
          Turn raw scan data into <em>reports clients actually read.</em>
        </h1>
        <p className="public-hero-lede">
          Clients and leadership don’t want a 200-page dump of technical violations. AccessPulse
          prepares clear, branded accessibility action plans that highlight real priorities,
          evidence, and next steps.
        </p>
        <div className="public-hero-actions">
          <Link className="primary-button button-link" href="/signup">
            Create an action plan <span aria-hidden="true">→</span>
          </Link>
          <Link className="secondary-button button-link" href="/product">
            Explore product tour
          </Link>
        </div>
      </section>

      <section
        className="marketing-section report-showcase"
        aria-labelledby="reports-showcase-title"
      >
        <div className="report-showcase-copy">
          <p className="eyebrow">Client-ready output</p>
          <h2 id="reports-showcase-title">
            Designed for executive briefing and developer execution
          </h2>
          <p>
            Bridge the gap between business managers who need clear progress metrics and engineering
            teams who need reproducible code snippets and visual evidence.
          </p>
          <ul className="marketing-check-list">
            <li>
              <AppIcon name="check" /> Plain-language remediation priorities with WCAG context
            </li>
            <li>
              <AppIcon name="check" /> Private screenshot evidence embedded for secure stakeholder
              sharing
            </li>
            <li>
              <AppIcon name="check" /> Standalone HTML export and print-ready PDF styling
            </li>
            <li>
              <AppIcon name="check" /> Explicit human review scope limitations and testing
              boundaries
            </li>
            <li>
              <AppIcon name="check" /> Historical scan comparisons showing resolved issues and
              regressions
            </li>
          </ul>
          <Link className="primary-button button-link" href="/signup">
            Create your first action plan <span aria-hidden="true">→</span>
          </Link>
        </div>

        <div className="report-paper" aria-label="Example client accessibility action plan preview">
          <div className="report-paper-cover">
            <span>AP</span>
            <small>AccessPulse Studio / Client briefing</small>
            <h3>
              Accessibility
              <br />
              action plan.
            </h3>
            <p>Prepared for Northstar Commerce</p>
          </div>
          <div className="report-paper-body">
            <p className="eyebrow">What we found</p>
            <strong>A practical starting point for remediation</strong>
            <div>
              <span>
                <b>12</b> pages checked
              </span>
              <span>
                <b>7</b> priorities
              </span>
              <span>
                <b>0</b> failed pages
              </span>
            </div>
            <hr />
            <small>01 &nbsp; An image needs a text alternative</small>
            <small>02 &nbsp; Interactive control missing accessible name</small>
            <small>03 &nbsp; Color contrast below required threshold</small>
          </div>
        </div>
      </section>

      <section className="marketing-section" aria-labelledby="fix-recommendations-title">
        <div className="marketing-section-heading">
          <h2 id="fix-recommendations-title">How to fix</h2>
        </div>
        <p>
          Clear, actionable steps for each issue help developers implement fixes quickly and
          correctly. Every recommendation includes plain-language explanations and technical details
          when needed.
        </p>
      </section>

      <section className="marketing-section trust-section" aria-labelledby="reports-benefits-title">
        <div className="marketing-section-heading">
          <p className="eyebrow">Built for professional teams</p>
          <h2 id="reports-benefits-title">Who benefits from AccessPulse reporting?</h2>
        </div>
        <div className="trust-grid">
          <article>
            <AppIcon name="team" />
            <h3>Digital Agencies</h3>
            <p>
              Share clear action plans that help clients understand priorities and follow
              remediation progress over time.
            </p>
          </article>
          <article>
            <AppIcon name="sites" />
            <h3>Ecommerce Brands</h3>
            <p>
              Maintain consistent shopping cart accessibility and protect brand reputation across
              new seasonal launches.
            </p>
          </article>
          <article>
            <AppIcon name="review" />
            <h3>Governance Teams</h3>
            <p>
              Provide transparent audit trails with explicit disclaimers showing ongoing, good-faith
              remediation effort.
            </p>
          </article>
          <article>
            <AppIcon name="issues" />
            <h3>Engineering Leads</h3>
            <p>
              Give developers exact HTML snippets and targeted selectors to resolve tickets without
              back-and-forth guessing.
            </p>
          </article>
        </div>
      </section>

      <section className="marketing-final-cta" aria-labelledby="reports-cta-title">
        <div>
          <p className="eyebrow">Export clean reports</p>
          <h2 id="reports-cta-title">Generate your first client action plan now.</h2>
          <p>
            Sign up for free and turn completed scan evidence into a clear accessibility briefing.
          </p>
        </div>
        <div className="marketing-final-actions">
          <Link className="primary-button button-link" href="/signup">
            Get started for free <span aria-hidden="true">→</span>
          </Link>
          <Link className="text-button" href="/signin">
            Sign in to existing account
          </Link>
        </div>
      </section>
    </PublicPageLayout>
  );
}
