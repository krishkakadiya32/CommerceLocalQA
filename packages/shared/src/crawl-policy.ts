import { isSameOrigin, normalizeCrawlUrl } from './network-security.js';

const BLOCKED_SEGMENTS = new Set([
  'logout',
  'log-out',
  'signout',
  'sign-out',
  'account',
  'admin',
  'wp-admin',
  'delete',
  'remove',
  'unsubscribe',
  'reset-password',
]);
const DESTRUCTIVE_QUERY = /^(?:action|do|operation)$/i;
const DESTRUCTIVE_VALUE = /^(?:delete|remove|logout|signout|unsubscribe|cancel)$/i;

export function isConservativelyBlockedRoute(input: string): boolean {
  const url = new URL(input);
  const segments = url.pathname
    .toLowerCase()
    .split('/')
    .filter(Boolean);
  if (segments.some((segment) => BLOCKED_SEGMENTS.has(segment))) return true;
  if (
    segments.includes('checkout') &&
    segments.some((segment) => ['cancel', 'delete', 'remove'].includes(segment))
  ) {
    return true;
  }
  if (
    (segments.includes('auth') || segments.includes('oauth')) &&
    segments.includes('callback')
  ) {
    return true;
  }
  for (const [key, value] of url.searchParams) {
    if (DESTRUCTIVE_QUERY.test(key) && DESTRUCTIVE_VALUE.test(value)) return true;
  }
  return false;
}

export interface EligibleCrawlUrl {
  url: string;
  crawlKey: string;
}

export function eligibleCrawlUrl(
  siteOrigin: string,
  currentPageUrl: string,
  discoveredHref: string,
): EligibleCrawlUrl | null {
  try {
    const resolved = new URL(discoveredHref, currentPageUrl).href;
    const crawlKey = normalizeCrawlUrl(resolved);
    if (!isSameOrigin(siteOrigin, crawlKey) || isConservativelyBlockedRoute(crawlKey)) return null;
    return { url: crawlKey, crawlKey };
  } catch {
    return null;
  }
}
