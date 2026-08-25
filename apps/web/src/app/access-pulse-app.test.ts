import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./access-pulse-app.tsx', import.meta.url), 'utf8');

describe('AccessPulse dashboard accessibility and evidence safety', () => {
  it('keeps the product boundary and semantic page structure visible', () => {
    expect(source).toContain('Automated testing detects only a subset');
    expect(source).toContain('PRODUCT_DISCLAIMER');
    expect(source).toContain('<main');
    expect(source).toContain('<nav');
    expect(source).toContain('Skip to dashboard content');
  });

  it('uses labelled native controls and announces asynchronous status', () => {
    expect(source).toContain('Search issues');
    expect(source).toContain('All impacts');
    expect(source).toContain('Axe rule');
    expect(source).toContain('Issue pagination');
    expect(source).toContain('Scan history pagination');
    expect(source).toContain('Review state');
    expect(source).toContain('Reviewer notes (optional)');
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
});
