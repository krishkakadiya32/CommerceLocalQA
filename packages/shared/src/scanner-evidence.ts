import { createHash } from 'node:crypto';

export const FINGERPRINT_VERSION = 1 as const;
export const MAX_EVIDENCE_SNIPPET_LENGTH = 1_000;
export const MAX_EVIDENCE_SUMMARY_LENGTH = 1_000;
export const MAX_PAGE_TITLE_LENGTH = 300;

const SAFE_ATTRIBUTES = new Set([
  'id',
  'role',
  'type',
  'name',
  'data-testid',
  'data-test',
  'data-qa',
]);

function compact(value: string, maximum: number): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, maximum);
}

function isStableId(value: string): boolean {
  return (
    value.length <= 128 &&
    !/\d{5,}/.test(value) &&
    !/^[a-f\d]{16,}$/i.test(value) &&
    !/^(react|ember|vue|radix|headlessui)[-_]/i.test(value)
  );
}

function safeAttributeValue(value: string): string | null {
  const normalized = compact(value, 128);
  if (!normalized || /bearer|password|secret|token|session|authorization/i.test(normalized)) {
    return null;
  }
  return normalized.replace(/["&<>]/g, '');
}

/** Keeps only a bounded opening tag and allowlisted structural attributes. */
export function sanitizeElementSnippet(input: string): string {
  const opening = input.match(/^\s*<([a-zA-Z][\w:-]*)([^>]*)>/);
  if (!opening) return '[element evidence redacted]';
  const tag = opening[1]!.toLowerCase();
  const attributes: string[] = [];
  const matcher = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let match: RegExpExecArray | null;
  while ((match = matcher.exec(opening[2] ?? ''))) {
    const name = match[1]!.toLowerCase();
    if (!SAFE_ATTRIBUTES.has(name)) continue;
    const value = safeAttributeValue(match[2] ?? match[3] ?? match[4] ?? '');
    if (!value || (name === 'id' && !isStableId(value))) continue;
    attributes.push(`${name}="${value}"`);
  }
  return compact(
    `<${tag}${attributes.length ? ` ${attributes.join(' ')}` : ''}>`,
    MAX_EVIDENCE_SNIPPET_LENGTH,
  );
}

export function evidenceHash(snippet: string, failureSummary: string): string {
  return createHash('sha256')
    .update(
      `${sanitizeElementSnippet(snippet)}|${compact(failureSummary, MAX_EVIDENCE_SUMMARY_LENGTH)}`,
    )
    .digest('hex');
}

function stableSelectorPart(value: string): string | null {
  let compacted = compact(value, 500)
    .replace(/:nth-(?:child|of-type)\([^)]*\)/gi, '')
    .replace(/\s*>\s*>/g, ' > ')
    .trim();
  if (!compacted || !/[a-z#[.]/i.test(compacted)) return null;
  const id = compacted.match(/#([\w-]+)/)?.[1];
  if (id && isStableId(id)) return `#${id}`;
  if (id)
    compacted = compacted.replace(new RegExp(`#${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`), '');
  const stableAttribute = compacted.match(
    /\[(data-testid|data-test|data-qa|role)=["']?([^\]"']+)/i,
  );
  if (stableAttribute) {
    const value = safeAttributeValue(stableAttribute[2]!);
    if (value) return `[${stableAttribute[1]!.toLowerCase()}="${value}"]`;
  }
  return compacted.slice(0, 500);
}

export function normalizeStableLocator(target: unknown, snippet: string, summary: string): string {
  const candidates = Array.isArray(target) ? target : [];
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    const normalized = stableSelectorPart(candidate);
    if (normalized) return normalized;
  }
  return `evidence:${evidenceHash(snippet, summary)}`;
}

export function normalizePageRoute(input: string): string {
  const url = new URL(input);
  return `${url.pathname || '/'}${url.search}`;
}

const SENSITIVE_QUERY_KEY =
  /(?:auth|token|secret|session|password|passwd|signature|credential|key)/i;

export function minimizePersistedUrl(input: string): string {
  const url = new URL(input);
  url.hash = '';
  for (const key of [...url.searchParams.keys()]) {
    if (SENSITIVE_QUERY_KEY.test(key)) url.searchParams.set(key, '[redacted]');
  }
  return url.href;
}

export function createIssueFingerprint(input: {
  siteId: string;
  normalizedRoute: string;
  axeRuleId: string;
  stableLocator: string;
}): string {
  return createHash('sha256')
    .update(
      `${FINGERPRINT_VERSION}|${input.siteId}|${input.normalizedRoute}|${input.axeRuleId}|${input.stableLocator}`,
    )
    .digest('hex');
}

export function truncateEvidenceSummary(input: string): string {
  return compact(input, MAX_EVIDENCE_SUMMARY_LENGTH);
}

export function truncatePageTitle(input: string): string {
  return compact(input, MAX_PAGE_TITLE_LENGTH);
}
