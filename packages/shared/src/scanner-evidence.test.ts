import { describe, expect, it } from 'vitest';

import {
  createIssueFingerprint,
  evidenceHash,
  normalizeStableLocator,
  sanitizeElementSnippet,
} from './scanner-evidence.js';

describe('scanner evidence minimization and fingerprinting', () => {
  it('removes values, text, handlers, URLs, and secret-bearing attributes', () => {
    const evidence = sanitizeElementSnippet(
      '<input id="email" value="person@example.test" aria-label="token-secret" onclick="steal()" data-testid="login-email">private text',
    );
    expect(evidence).toBe('<input id="email" data-testid="login-email">');
    expect(evidence).not.toMatch(/person|private|onclick|token-secret/);
  });

  it('does not retain generated identifiers', () => {
    expect(sanitizeElementSnippet('<div id="react-123456789">name</div>')).toBe('<div>');
  });

  it('prefers stable selectors and removes positional selectors', () => {
    expect(normalizeStableLocator(['main > button#save:nth-child(2)'], '<button>', 'x')).toBe(
      '#save',
    );
    expect(normalizeStableLocator(['ul > li:nth-child(4)'], '<li>', 'x')).toBe('ul > li');
  });

  it('uses deterministic versioned fingerprints and evidence hashes', () => {
    const input = {
      siteId: 'site-a',
      normalizedRoute: '/',
      axeRuleId: 'image-alt',
      stableLocator: '#hero',
    };
    expect(createIssueFingerprint(input)).toBe(createIssueFingerprint({ ...input }));
    expect(createIssueFingerprint({ ...input, siteId: 'site-b' })).not.toBe(
      createIssueFingerprint(input),
    );
    expect(evidenceHash('<img id="hero" src="private">', 'missing alt')).toHaveLength(64);
  });

  it('keeps stable semantic identity across DOM reordering and rejects generated ids', () => {
    const before = normalizeStableLocator(
      ['main > div:nth-child(2) > button[data-testid="buy"]'],
      '<button data-testid="buy">',
      'x',
    );
    const after = normalizeStableLocator(
      ['main > div:nth-child(9) > button[data-testid="buy"]'],
      '<button data-testid="buy">',
      'x',
    );
    expect(before).toBe('[data-testid="buy"]');
    expect(after).toBe(before);
    expect(normalizeStableLocator(['div#react-123456789'], '<div>', 'x')).not.toContain(
      'react-123456789',
    );
  });
});
