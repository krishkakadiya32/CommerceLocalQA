'use client';

import { PRODUCT_DISCLAIMER } from '@accesspulse/shared';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { AppIcon } from './app-icon';

export interface PublicLayoutProps {
  children: ReactNode;
}

const PUBLIC_NAV_LINKS = [
  { href: '/product', label: 'Product' },
  { href: '/workflow', label: 'Workflow' },
  { href: '/reports', label: 'Reports' },
  { href: '/security', label: 'Security' },
  { href: '/contact', label: 'Contact' },
] as const;

export function PublicHeader() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="auth-navigation" role="banner">
      <Link className="brand" href="/" onClick={() => setMobileOpen(false)}>
        <span className="brand-mark" aria-hidden="true">
          AP
        </span>
        <span>AccessPulse</span>
      </Link>

      <nav
        className={`public-desktop-nav ${mobileOpen ? 'mobile-active' : ''}`}
        aria-label="Public navigation"
      >
        {PUBLIC_NAV_LINKS.map(({ href, label }) => {
          const isActive = pathname === href;
          return (
            <Link
              key={href}
              href={href}
              className={isActive ? 'active' : undefined}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => setMobileOpen(false)}
            >
              {label}
            </Link>
          );
        })}
      </nav>

      <div className="auth-navigation-actions">
        <Link
          className={`text-button ${pathname === '/signin' ? 'active' : ''}`}
          href="/signin"
          onClick={() => setMobileOpen(false)}
        >
          Sign in
        </Link>
        <Link
          className="button-link primary-button public-cta-btn"
          href="/signup"
          onClick={() => setMobileOpen(false)}
        >
          Get started <span aria-hidden="true">→</span>
        </Link>
        <button
          type="button"
          className="public-mobile-toggle"
          aria-expanded={mobileOpen}
          aria-label={mobileOpen ? 'Close public navigation menu' : 'Open public navigation menu'}
          onClick={() => setMobileOpen((open) => !open)}
        >
          <span className="mobile-toggle-bar" />
          <span className="mobile-toggle-bar" />
          <span className="mobile-toggle-bar" />
        </button>
      </div>
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer className="marketing-footer" role="contentinfo">
      <div className="footer-top-row">
        <div className="footer-brand-col">
          <Link className="brand" href="/">
            <span className="brand-mark" aria-hidden="true">
              AP
            </span>
            <span>AccessPulse</span>
          </Link>
          <p className="footer-tagline">
            Continuous accessibility monitoring with reproducible evidence, clear remediation, and
            human review.
          </p>
        </div>
        <nav className="footer-nav-col" aria-label="Platform navigation">
          <strong>Platform</strong>
          <Link href="/product">Product tour</Link>
          <Link href="/workflow">Monitoring workflow</Link>
          <Link href="/reports">Client reports</Link>
        </nav>
        <nav className="footer-nav-col" aria-label="Trust and support navigation">
          <strong>Trust &amp; Help</strong>
          <Link href="/security">Security &amp; SSRF</Link>
          <Link href="/contact">Contact support</Link>
        </nav>
        <nav className="footer-nav-col" aria-label="Account navigation">
          <strong>Workspace</strong>
          <Link href="/signin">Sign in</Link>
          <Link href="/signup">Create account</Link>
        </nav>
      </div>

      <div className="footer-disclaimer-card" role="note">
        <div className="disclaimer-header">
          <AppIcon name="shield" />
          <strong>Automation supports—not replaces—expert review</strong>
        </div>
        <p>{PRODUCT_DISCLAIMER}</p>
      </div>

      <div className="footer-bottom-row">
        <small>© {new Date().getUTCFullYear()} AccessPulse. All rights reserved.</small>
        <div className="footer-bottom-links">
          <Link href="/security">Security policy</Link>
          <Link href="/contact">Support desk</Link>
        </div>
      </div>
    </footer>
  );
}

export function PublicPageLayout({ children }: PublicLayoutProps) {
  return (
    <div className="public-page-shell">
      <PublicHeader />
      <main className="public-page-main">{children}</main>
      <PublicFooter />
    </div>
  );
}
