import type { Metadata } from 'next';
import { PublicPageLayout } from './public-shell';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'AccessPulse - Accessibility Monitoring',
  description: 'Continuous accessibility monitoring with reproducible evidence and human review.',
};

export default function HomePage() {
  return (
    <PublicPageLayout>
      <section className="public-hero" aria-labelledby="home-hero-title">
        <p className="eyebrow">
          <span aria-hidden="true" /> Continuous accessibility monitoring
        </p>
        <h1 id="home-hero-title">
          Catch accessibility issues <em>before they reach your users.</em>
        </h1>
        <p className="public-hero-lede">
          AccessPulse scans your website, captures reproducible evidence, and prioritizes fixes so
          your team can remediate efficiently. Get clear action plans, not noisy reports.
        </p>
        <div className="public-hero-actions">
          <Link className="primary-button button-link" href="/signup">
            Get started free <span aria-hidden="true">→</span>
          </Link>
          <Link className="secondary-button button-link" href="/signin">
            Sign in to your workspace
          </Link>
        </div>
      </section>
    </PublicPageLayout>
  );
}
