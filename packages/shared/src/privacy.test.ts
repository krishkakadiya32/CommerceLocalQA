import { describe, expect, it } from 'vitest';

import { isSensitiveQueryParameter, redactUrlForDisplay, safeLogUrl } from './privacy.js';

describe('privacy URL redaction', () => {
  it('redacts allowlisted secret names case-insensitively without removing useful identity', () => {
    const value = redactUrlForDisplay(
      'https://user:pass@example.test/products?product=123&Access_Token=secret&signature=signed#private',
    );
    expect(value).toContain('product=123');
    expect(value).toContain('Access_Token=%5Bredacted%5D');
    expect(value).toContain('signature=%5Bredacted%5D');
    expect(value).not.toContain('secret');
    expect(value).not.toContain('user:pass');
    expect(value).not.toContain('#private');
  });

  it('does not over-redact harmless parameter names containing key-like words', () => {
    expect(isSensitiveQueryParameter('monkey')).toBe(false);
    expect(isSensitiveQueryParameter('keyboard')).toBe(false);
    expect(safeLogUrl('https://example.test/?monkey=banana&api-key=nope')).toContain(
      'monkey=banana',
    );
    expect(safeLogUrl('https://example.test/?api-key=nope')).not.toContain('nope');
  });
});
