import type { Metadata } from 'next';
import Link from 'next/link';
import { AppIcon } from '../app-icon';
import { PublicPageLayout } from '../public-shell';

export const metadata: Metadata = {
  title: 'Product Tour | AccessPulse',
  description:
    'Explore AccessPulse features: clear plain-language findings, reproducible screenshot evidence, issue lifecycle tracking, and human review workflows.',
};

export default function ProductPage() {
  return (
    <PublicPageLayout>
      <section className="public-hero" aria-labelledby="product-hero-title">
        <p className="eyebrow">
          <span aria-hidden="true" /> Accessibility monitoring without the noise
        </p>
        <h1 id="product-hero-title">
          From noisy test output to <em>work teams can actually finish.</em>
        </h1>
        <p className="public-hero-lede">
          AccessPulse separates the decision from the implementation detail. Stakeholders see what
          matters, developers get the exact code and screenshot evidence, and teams keep one shared
          record of what changed.
        </p>
        <div className="public-hero-actions">
          <Link className="primary-button button-link" href="/signup">
            Create free workspace <span aria-hidden="true">→</span>
          </Link>
          <Link className="secondary-button button-link" href="/workflow">
            Explore 4-step workflow
          </Link>
        </div>
      </section>

      <section
        className="marketing-section marketing-product"
        id="features"
        aria-labelledby="features-title"
      >
        <div className="marketing-section-heading">
          <p className="eyebrow">A calmer way to remediate</p>
          <h2 id="features-title">Purpose-built features for digital accessibility</h2>
          <p>
            Traditional accessibility scanners dump hundreds of confusing WCAG tags. AccessPulse
            organizes findings into understandable priorities backed by reproducible evidence.
          </p>
        </div>

        <div className="marketing-feature-grid">
          <article className="marketing-feature marketing-feature-primary">
            <span className="marketing-feature-icon">
              <AppIcon name="issues" />
            </span>
            <p className="eyebrow">Clear findings</p>
            <h3>Understand the problem before opening developer tools.</h3>
            <p>
              Every issue leads with a plain-language title, severity, affected page, impact, and
              practical fix instructions.
            </p>
            <div className="marketing-issue-demo" aria-label="Example accessibility finding">
              <span className="status status-regressed">Regressed</span>
              <strong>An image needs a text alternative</strong>
              <small>/products/summer-collection</small>
              <p>
                <b>How to fix:</b> Add concise alternative text that communicates the image’s
                purpose.
              </p>
              <span>
                Technical details <span aria-hidden="true">⌄</span>
              </span>
            </div>
          </article>

          <article className="marketing-feature">
            <span className="marketing-feature-icon">
              <AppIcon name="scans" />
            </span>
            <p className="eyebrow">Reliable lifecycle</p>
            <h3>Know what opened, what was fixed, and what came back.</h3>
            <p>
              Comparable rescans track open, fixed, regressed, and ignored work without turning
              partial coverage into false confidence.
            </p>
            <div className="lifecycle-demo" aria-label="Issue lifecycle example">
              <span>
                <i /> Open
              </span>
              <span>
                <i /> Fixed
              </span>
              <span>
                <i /> Regressed
              </span>
            </div>
          </article>

          <article className="marketing-feature">
            <span className="marketing-feature-icon">
              <AppIcon name="review" />
            </span>
            <p className="eyebrow">Human judgment</p>
            <h3>Keep the checks automation cannot answer in the same workflow.</h3>
            <p>
              Document keyboard, screen-reader, content, and task-flow review alongside automated
              findings—without pretending they are interchangeable.
            </p>
            <div className="review-demo" aria-hidden="true">
              <span className="review-demo-check">✓</span>
              <span>
                <strong>Keyboard navigation</strong>
                <small>Reviewed by a team member</small>
              </span>
            </div>
          </article>
        </div>
      </section>

      <section className="marketing-section trust-section" aria-labelledby="spec-title">
        <div className="marketing-section-heading">
          <p className="eyebrow">Engineered for production</p>
          <h2 id="spec-title">Security controls underneath</h2>
        </div>
        <div className="trust-grid">
          <article>
            <AppIcon name="shield" />
            <h3>Same-origin scanner</h3>
            <p>
              Bounded crawling respects crawl limits and prevents unauthorized perimeter egress.
            </p>
          </article>
          <article>
            <AppIcon name="evidence" />
            <h3>Time-bound storage</h3>
            <p>
              Evidence screenshots are securely stored in private bucket storage with scoped access
              tokens.
            </p>
          </article>
          <article>
            <AppIcon name="team" />
            <h3>Multi-tenant isolation</h3>
            <p>
              Organization membership checks and organization-scoped queries protect every workspace
              boundary.
            </p>
          </article>
          <article>
            <AppIcon name="review" />
            <h3>Deterministic rescans</h3>
            <p>
              Normalized fingerprinted issues allow teams to track regression trends over time with
              zero guessing.
            </p>
          </article>
        </div>
      </section>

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
