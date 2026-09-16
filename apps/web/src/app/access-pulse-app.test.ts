import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { AccessPulseApp } from './access-pulse-app';

const source = readFileSync(new URL('./access-pulse-app.tsx', import.meta.url), 'utf8');
const authSource = readFileSync(new URL('./auth-flow.tsx', import.meta.url), 'utf8');
const homeSource = readFileSync(new URL('./page.tsx', import.meta.url), 'utf8');
const publicShellSource = readFileSync(new URL('./public-shell.tsx', import.meta.url), 'utf8');
const styles = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');

describe('AccessPulse dashboard accessibility and evidence safety', () => {
  it('renders exactly one semantic heading before the session request completes', () => {
    const html = renderToStaticMarkup(createElement(AccessPulseApp));
    expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1);
    expect(html).toContain('<h1>Preparing your workspace…</h1>');
  });

  it('keeps the product boundary and semantic page structure visible', () => {
    expect(source).toContain('Automated testing detects only a subset');
    expect(source).toContain('PRODUCT_DISCLAIMER');
    expect(source).toContain('<main');
    expect(source).toContain('<nav');
    expect(source).toContain('Skip to dashboard content');
  });

  it('uses labelled native controls and announces asynchronous status', () => {
    expect(source).toContain('Issues');
    expect(source).toContain('impact-counts');
    expect(source).toContain('guided-step-header');
    expect(source).toContain('guided-step-content');
    expect(source).toContain('issue-card');
    expect(source).toContain('what-is-wrong');
    expect(source).toContain('how-to-fix');
    expect(source).toContain('Technical details');
    expect(source).toContain('aria-live="polite"');
    expect(source).toContain('<select');
    expect(source).toContain('<button');
  });

  it('renders scanner evidence as inert text instead of executable HTML', () => {
    expect(source).not.toContain('dangerouslySetInnerHTML');
    expect(source).toContain('<code>{occurrence.htmlSnippet}</code>');
    expect(source).toContain('safeHttpUrl');
  });

  it('requests temporary screenshot access and keeps destructive erasure explicit', () => {
    expect(source).toContain('/access`');
    expect(source).toContain('Open screenshot evidence for');
    expect(source).toContain('ERASE ORGANIZATION');
    expect(source).not.toContain('objectKey');
  });

  it('renders server-derived billing state without client Price identifiers or forged success', () => {
    expect(source).toContain('/v1/billing');
    expect(source).toContain('/v1/billing/checkout');
    expect(source).toContain('/v1/billing/portal');
    expect(source).toContain('verified Stripe subscription state');
    expect(source).toContain('Scans this UTC month');
    expect(source).not.toContain('price_starter');
    expect(source).not.toContain('STRIPE_SECRET_KEY');
  });

  it('provides accessible account, verification, recovery, and session controls', () => {
    expect(source).not.toContain('Open My Profile');
    expect(source).toContain('Open account menu');
    expect(source).toContain('aria-haspopup="menu"');
    expect(source).toContain('aria-label="Account menu"');
    expect(source).not.toContain('sidebar-account-navigation');
    expect(source).not.toContain('account-mobile-navigation');
    expect(source).toContain('Personal information');
    expect(source).toContain('Email &amp; password');
    expect(source).toContain('Security');
    expect(source).toContain('Sessions');
    expect(source).toContain('Verify your email');
    expect(source).toContain('Resend verification email');
    expect(authSource).toContain('Forgot password?');
    expect(source).toContain('Sign out all other sessions');
    expect(source).toContain('Verified');
    expect(source).toContain('Not verified');
  });

  it('does not advertise unavailable mobile verification as a customer feature', () => {
    expect(source).not.toContain('Mobile verification');
    expect(source).not.toContain('Send verification code');
    expect(source).not.toContain('Verify mobile number');
  });

  it('never exposes verification credentials through a frontend test endpoint', () => {
    expect(source).not.toContain('/test/messages');
    expect(source).not.toContain('verificationToken');
    expect(source).not.toContain('otpCode');
  });

  it('provides a consistent premium shell and accessible destructive confirmations', () => {
    expect(source).toContain('Primary navigation');
    expect(source).toContain('Human Review');
    expect(source).toContain('Team & organization');
    expect(source).toContain('role="dialog"');
    expect(source).toContain('aria-modal="true"');
    expect(source).toContain('returnFocusRef');
    expect(source).toContain("event.key === 'Escape'");
    expect(source).not.toContain('window.confirm');
    expect(source).not.toContain('window.prompt');
  });

  it('keeps automated findings and human review explicitly separate', () => {
    expect(source).toContain('Automated findings');
    expect(source).toContain('Human workflow');
    expect(source).toContain('never marked');
    expect(source).toContain('does not create a compliance');
    expect(source).toContain('manual-review-groups');
    expect(source).toContain('No human review has been loaded yet');
  });

  it('keeps Evidence discoverable with an honest empty state', () => {
    expect(source).toContain('Screenshot evidence');
    expect(source).toContain('No screenshot evidence available');
    expect(source).toContain('Private, retained screenshots');
    expect(source).toContain('never replace');
  });

  it('prevents duplicate authentication submissions while requests are pending', () => {
    expect(authSource).toContain('submittingRef.current');
    expect(authSource).toContain('aria-busy={submitting}');
    expect(authSource).toContain('Please wait…');
  });

  it('includes visible focus, responsive navigation, and reduced-motion safeguards', () => {
    expect(styles).toContain(':focus-visible');
    expect(styles).toContain('@media (prefers-reduced-motion: reduce)');
    expect(styles).toContain('@media (max-width: 620px)');
    expect(styles).toContain('--critical-soft');
  });

  it('uses truthful public product language without fabricated claims', () => {
    expect(homeSource).toContain('Continuous accessibility monitoring');
    expect(homeSource).toContain('reproducible evidence');
    expect(publicShellSource).toContain('Automation supports—not replaces—expert review');
    const publicSources = `${homeSource}\n${publicShellSource}`;
    expect(publicSources).not.toContain('10K+');
    expect(publicSources).not.toContain('$250M');
    expect(publicSources).not.toContain('Accessibility Score');
    expect(publicSources).not.toContain('WCAG compliant');
    expect(publicSources).not.toContain('ADA compliant');
  });

  it('provides professional recovery, onboarding, failure, and pending-action states', () => {
    expect(source).toContain('AccessPulse is temporarily unavailable');
    expect(source).toContain('Billing information is temporarily unavailable');
    expect(source).toContain('Website monitoring workflow');
    expect(source).toContain('Fix and rescan');
    expect(source).toContain('Complete human review');
    expect(source).toContain('scanFailureCopy');
    expect(source).not.toContain('<code>{scan.errorCode}</code>');
    expect(source).toContain('pendingActionsRef');
    expect(source).toContain("pendingAction === 'request-verification'");
    expect(source).toContain("pendingAction === 'billing-checkout'");
    expect(source).toContain('No other active sessions were found.');
    expect(source).not.toContain('Additional authenticator-based protection is planned');
  });

  it('provides comprehensive failure copy for worker security and contract errors', () => {
    expect(source).toContain('NETWORK_PRIVATE_IP_BLOCKED');
    expect(source).toContain('NETWORK_HOST_PROHIBITED');
    expect(source).toContain('NETWORK_INVALID_HOST');
    expect(source).toContain('SITE_ARCHIVED');
    expect(source).toContain('JOB_CONTRACT_MISMATCH');
    expect(source).toContain('WORKER_INTERNAL_ERROR');
  });

  it('guards polling against overlapping requests, background thrash, and stale form values', () => {
    expect(source).toContain('scanRequestsInFlight');
    expect(source).toContain('latestScanDetailRef');
    expect(source).toContain("document.visibilityState === 'hidden'");
    expect(source).toContain('key={selectedSite.id}');
    expect(source).toContain('Website management');
    expect(source).toContain('Archiving and lifecycle settings for this website are available');
  });

  it('formats dates safely in UTC without raw client locale hydration hazards', () => {
    expect(source).toContain('function formatUtcDateTime(');
    expect(source).toContain('function formatUtcDate(');
    expect(source).toContain("timeZone: 'UTC'");
    const rawLocaleCalls = (source.match(/\.toLocale(?:String|DateString)\(/g) ?? []).length;
    expect(rawLocaleCalls).toBe(2);
  });

  it('provides accessible severity triage without presenting page counts as global totals', () => {
    expect(source).toContain('impact-filter-bar');
    expect(source).toContain('impact-pill');
    expect(source).toContain('aria-pressed={issueImpactFilter');
    expect(source.includes('issues.filter((i) => i.impact')).toBe(false);
    expect(source).toContain('header-live-scan-badge');
    expect(source).toContain('site-quick-actions');
    expect(styles).toContain('.remediation-grid');
    expect(styles).toContain('.pill-count');
    expect(styles).toContain('.header-live-scan-badge');
    expect(styles).toContain('.site-quick-actions');
  });
});
