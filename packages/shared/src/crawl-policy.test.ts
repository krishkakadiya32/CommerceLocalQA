import { describe, expect, it } from 'vitest';

import { eligibleCrawlUrl, isConservativelyBlockedRoute } from './crawl-policy.js';

describe('M5 crawl URL policy', () => {
  const origin = 'https://example.test';

  it('resolves relatives, drops fragments/tracking, and preserves meaningful queries', () => {
    expect(
      eligibleCrawlUrl(origin, `${origin}/products/`, '../pricing?utm_source=x#plans'),
    ).toEqual({ url: `${origin}/pricing`, crawlKey: `${origin}/pricing` });
    expect(eligibleCrawlUrl(origin, origin, '/products?product=123&page=2')?.crawlKey).toBe(
      `${origin}/products?product=123&page=2`,
    );
  });

  it.each([
    '/logout',
    '/user/sign-out',
    '/account/profile',
    '/admin/posts',
    '/wp-admin',
    '/cart/remove',
    '/checkout/cancel',
    '/reset-password',
    '/oauth/callback',
    '/items?action=delete',
  ])('blocks conservative action route %s', (path) => {
    expect(isConservativelyBlockedRoute(`${origin}${path}`)).toBe(true);
    expect(eligibleCrawlUrl(origin, origin, path)).toBeNull();
  });

  it.each([
    'mailto:a@example.test',
    'tel:123',
    'javascript:alert(1)',
    'data:text/plain,x',
    'file:///x',
    'ftp://example.test/x',
    'https://other.test/x',
  ])('rejects unsupported or cross-origin URL %s', (url) =>
    expect(eligibleCrawlUrl(origin, origin, url)).toBeNull(),
  );

  it('does not over-block public checkout and content routes', () => {
    expect(eligibleCrawlUrl(origin, origin, '/checkout')).not.toBeNull();
    expect(eligibleCrawlUrl(origin, origin, '/products/removable-wallpaper')).not.toBeNull();
  });
});
