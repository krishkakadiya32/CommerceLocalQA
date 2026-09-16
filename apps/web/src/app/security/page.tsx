import { PRODUCT_DISCLAIMER } from '@accesspulse/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { AppIcon } from '../app-icon';
import { PublicPageLayout } from '../public-shell';

export const metadata: Metadata = {
  title: 'Security & Trust | AccessPulse',
  description:
    'Learn about AccessPulse security architecture: SSRF protection, strict tenant isolation, time-bound evidence access, and responsible automated testing.',
};

export default function SecurityPage() {
  return (
    <PublicPageLayout>
      <section className="public-hero" aria-labelledby="security-hero-title">
        <p className="eyebrow">
          <span aria-hidden="true" /> Trust, Boundaries &amp; Data Integrity
        </p>
        <h1 id="security-hero-title">
          Security at every <em>product boundary.</em>
        </h1>
        <p className="public-hero-lede">
          AccessPulse is designed from day one to treat security, ownership verification, and
          evidence privacy as non-negotiable core requirements—not afterthought checkboxes.
        </p>
        <div className="public-hero-actions">
          <Link className="primary-button button-link" href="/signup">
            Create verified workspace <span aria-hidden="true">→</span>
          </Link>
          <Link className="secondary-button button-link" href="/contact">
            Contact security team
          </Link>
        </div>
      </section>

      <section className="marketing-section trust-section" aria-labelledby="pillars-title">
        <div className="marketing-section-heading">
          <p className="eyebrow">Defense in depth</p>
          <h2 id="pillars-title">Four foundational security controls</h2>
          <p>
            Whether running our scanner or managing your team members, our architecture enforces
            strict boundaries.
          </p>
        </div>

        <div className="trust-grid">
          <article>
            <AppIcon name="shield" />
            <h3>1. Verified Origin Ownership</h3>
            <p>
              Scans cannot be launched against arbitrary targets. Every domain requires
              cryptographic verification via a unique HTML meta tag before crawler jobs can be
              scheduled.
            </p>
          </article>
          <article>
            <AppIcon name="scans" />
            <h3>2. SSRF &amp; Perimeter Defense</h3>
            <p>
              The browser worker applies bounded navigation and network validation. Private IP
              ranges (RFC1918, RFC4193), cloud metadata endpoints (169.254.169.254), and internal
              hostnames are blocked before connection.
            </p>
          </article>
          <article>
            <AppIcon name="team" />
            <h3>3. Strict Tenant Isolation</h3>
            <p>
              Data queries and mutation endpoints require active organization context. Authorization
              checks and organization-scoped queries prevent cross-workspace access.
            </p>
          </article>
          <article>
            <AppIcon name="evidence" />
            <h3>4. Private &amp; Time-bound Evidence</h3>
            <p>
              Screenshot artifacts captured during scans are stored in private object storage. Files
              are never public and can only be viewed through ephemeral, cryptographically signed
              access URLs.
            </p>
          </article>
        </div>
      </section>

      <section className="marketing-section" aria-labelledby="disclaimer-title">
        <div className="footer-disclaimer-card" style={{ maxWidth: '800px', margin: '0 auto' }}>
          <div className="disclaimer-header">
            <AppIcon name="shield" />
            <h3 id="disclaimer-title" style={{ margin: 0, fontSize: '1.05rem', fontWeight: 600 }}>
              Automation supports—not replaces—expert review
            </h3>
          </div>
          <p style={{ marginTop: '0.75rem', lineHeight: '1.6' }}>{PRODUCT_DISCLAIMER}</p>
        </div>
      </section>

      <section className="marketing-final-cta" aria-labelledby="sec-cta-title">
        <div>
          <p className="eyebrow">Enterprise-ready assurance</p>
          <h2 id="sec-cta-title">Have questions about our security controls?</h2>
          <p>
            Our engineering team is happy to review your organization’s vendor assessment or
            technical requirements.
          </p>
        </div>
        <div className="marketing-final-actions">
          <Link className="primary-button button-link" href="/contact">
            Reach out to our team <span aria-hidden="true">→</span>
          </Link>
          <Link className="text-button" href="/signup">
            Create an account
          </Link>
        </div>
      </section>
    </PublicPageLayout>
  );
}
