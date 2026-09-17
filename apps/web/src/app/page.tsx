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
      {/* Hero Section */}
      <section className="public-hero" aria-labelledby="home-hero-title">
        <div className="public-hero-content">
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
            <Link className="secondary-button button-link" href="/workflow">
              See how it works <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
      </section>

      {/* How It Works Preview */}
      <section className="public-how-it-works" aria-label="How AccessPulse works">
        <div className="public-section-container">
          <h2 className="public-section-title">How it works</h2>
          <p className="public-section-subtitle">
            Add your website, verify ownership, run scans, fix issues, and track progress.
          </p>
          <div className="public-workflow-preview">
            <div className="public-workflow-step">
              <div className="public-workflow-step-icon">
                <span aria-hidden="true">1</span>
              </div>
              <h3 className="public-workflow-step-title">Add website</h3>
              <p className="public-workflow-step-desc">
                Enter your website URL and give it a name in your workspace.
              </p>
            </div>
            <div className="public-workflow-step">
              <div className="public-workflow-step-icon">
                <span aria-hidden="true">2</span>
              </div>
              <h3 className="public-workflow-step-title">Verify ownership</h3>
              <p className="public-workflow-step-desc">
                Add a unique meta tag to your homepage to prove you own the site.
              </p>
            </div>
            <div className="public-workflow-step">
              <div className="public-workflow-step-icon">
                <span aria-hidden="true">3</span>
              </div>
              <h3 className="public-workflow-step-title">Run scan</h3>
              <p className="public-workflow-step-desc">
                AccessPulse safely crawles your public pages and checks for accessibility issues.
              </p>
            </div>
            <div className="public-workflow-step">
              <div className="public-workflow-step-icon">
                <span aria-hidden="true">4</span>
              </div>
              <h3 className="public-workflow-step-title">Fix & rescan</h3>
              <p className="public-workflow-step-desc">
                Prioritize fixes, implement them, then rescan to verify progress and catch
                regressions.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Product Value Preview */}
      <section className="public-product-value" aria-label="What AccessPulse provides">
        <div className="public-section-container">
          <h2 className="public-section-title">What you get</h2>
          <p className="public-section-subtitle">
            Everything you need to find, fix, and prove accessibility improvements.
          </p>
          <div className="public-value-grid">
            <div className="public-value-card">
              <h3 className="public-value-title">Prioritized issues</h3>
              <p className="public-value-desc">
                Issues are automatically ranked by impact and occurrence so you fix what matters
                most.
              </p>
            </div>
            <div className="public-value-card">
              <h3 className="public-value-title">Reproducible evidence</h3>
              <p className="public-value-desc">
                Screenshots and DOM snippets help developers reproduce and verify each issue.
              </p>
            </div>
            <div className="public-value-card">
              <h3 className="public-value-title">Remediation guidance</h3>
              <p className="public-value-desc">
                Clear fix instructions with code examples and WCAG references for each issue.
              </p>
            </div>
            <div className="public-value-card">
              <h3 className="public-value-title">Human review</h3>
              <p className="public-value-desc">
                Manual checks for keyboard navigation, screen reader usability, and more.
              </p>
            </div>
            <div className="public-value-card">
              <h3 className="public-value-title">Client-ready reports</h3>
              <p className="public-value-desc">
                Generate professional reports that show progress and next steps for stakeholders.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Report Preview */}
      <section className="public-report-preview" aria-label="See what reports look like">
        <div className="public-section-container">
          <h2 className="public-section-title">See your progress</h2>
          <p className="public-section-subtitle">
            Clear, actionable reports that show what's improved and what needs attention.
          </p>
          <div className="public-report-preview-content">
            <div className="public-report-preview-image">
              {/* Placeholder for report visualization */}
              <div className="public-report-placeholder">
                <h4>Accessibility Progress Report</h4>
                <p>• 12 issues found</p>
                <p>• 8 issues fixed</p>
                <p>• 2 issues regressed</p>
                <p>• 92% improvement rate</p>
              </div>
            </div>
            <div className="public-report-preview-details">
              <h3 className="public-report-title">Executive summary</h3>
              <p className="public-report-desc">
                Get a high-level view of your accessibility health with clear metrics and trends.
              </p>
              <h3 className="public-report-title">Issue details</h3>
              <p className="public-report-desc">
                Every issue includes reproducible evidence, fix guidance, and status tracking.
              </p>
              <h3 className="public-report-title">Historical tracking</h3>
              <p className="public-report-desc">
                Monitor improvements over time and demonstrate compliance efforts.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Trust Preview */}
      <section className="public-trust-preview" aria-label="Why you can trust AccessPulse">
        <div className="public-section-container">
          <h2 className="public-section-title">Built for trust and safety</h2>
          <p className="public-section-subtitle">
            Your data and your users' data are protected by design.
          </p>
          <div className="public-trust-grid">
            <div className="public-trust-item">
              <div className="public-trust-icon">
                <span aria-hidden="true">🔒</span>
              </div>
              <div className="public-trust-content">
                <h3 className="public-trust-title">Safe scanning</h3>
                <p className="public-trust-desc">
                  SSRF protection, same-origin rules, and bounded crawling keep scans safe.
                </p>
              </div>
            </div>
            <div className="public-trust-item">
              <div className="public-trust-icon">
                <span aria-hidden="true">🏷️</span>
              </div>
              <div className="public-trust-content">
                <h3 className="public-trust-title">Verified ownership</h3>
                <p className="public-trust-desc">
                  Prove you own each website before we scan—no unauthorized access.
                </p>
              </div>
            </div>
            <div className="public-trust-item">
              <div className="public-trust-icon">
                <span aria-hidden="true">🏢</span>
              </div>
              <div className="public-trust-content">
                <h3 className="public-trust-title">Tenant isolation</h3>
                <p className="public-trust-desc">
                  Each workspace is completely isolated—data never leaks between customers.
                </p>
              </div>
            </div>
            <div className="public-trust-item">
              <div className="public-trust-icon">
                <span aria-hidden="true">📸</span>
              </div>
              <div className="public-trust-content">
                <h3 className="public-trust-title">Private evidence</h3>
                <p className="public-trust-desc">
                  Screenshots and evidence are stored privately and accessible only to your team.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Who It's For */}
      <section className="public-who-is-for" aria-label="Who AccessPulse is for">
        <div className="public-section-container">
          <h2 className="public-section-title">Made for teams that care about accessibility</h2>
          <div className="public-who-grid">
            <div className="public-who-item">
              <h3 className="public-who-title">Digital agencies</h3>
              <p className="public-who-desc">
                Show clients proactive accessibility monitoring and deliver clear remediation
                reports.
              </p>
            </div>
            <div className="public-who-item">
              <h3 className="public-who-title">Ecommerce teams</h3>
              <p className="public-who-desc">
                Catch accessibility barriers that could block customers from completing purchases.
              </p>
            </div>
            <div className="public-who-item">
              <h3 className="public-who-title">SaaS companies</h3>
              <p className="public-who-desc">
                Ensure your application is usable by everyone, reducing legal risk and improving
                satisfaction.
              </p>
            </div>
            <div className="public-who-item">
              <h3 className="public-who-title">Accessibility specialists</h3>
              <p className="public-who-desc">
                Focus your expertise on complex issues while automation handles routine checking.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="public-final-cta" aria-label="Ready to get started">
        <div className="public-section-container">
          <h2 className="public-section-title">
            Ready to catch accessibility issues before your users do?
          </h2>
          <p className="public-section-subtitle">
            Start your free trial and add your first website in minutes.
          </p>
          <div className="public-cta-actions">
            <Link className="primary-button button-link" href="/signup">
              Get started free <span aria-hidden="true">→</span>
            </Link>
            <Link className="secondary-button button-link" href="/product">
              Learn more about the product <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
      </section>
    </PublicPageLayout>
  );
}
