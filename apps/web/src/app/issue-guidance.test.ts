import { describe, expect, it } from 'vitest';
import { issueGuidance } from './issue-guidance';

describe('customer remediation guidance', () => {
  it('distinguishes meaningful, decorative, and linked images', () => {
    const result = issueGuidance({ axeRuleId: 'image-alt' });
    expect(result.title).toBe('An image needs a text alternative');
    expect(result.steps.join(' ')).toContain('empty alt');
    expect(result.steps.join(' ')).toContain('destination or action');
  });

  it.each([
    ['button-name', 'visible text'],
    ['link-name', 'destination'],
    ['label', 'placeholder'],
    ['color-contrast', '4.5:1'],
    ['document-title', 'document head'],
    ['html-has-lang', 'lang attribute'],
    ['heading-order', 'CSS'],
  ])('provides a concrete change and a verification step for %s', (axeRuleId, instruction) => {
    const result = issueGuidance({ axeRuleId });
    expect(result.steps.join(' ')).toContain(instruction);
    expect(result.steps.at(-1)).toContain('scan again');
    expect(result.consequence.length).toBeGreaterThan(40);
  });

  it('does not invent a rule-specific solution for unknown findings', () => {
    const result = issueGuidance({
      axeRuleId: 'future-rule',
      title: 'Reported title',
      description: 'Reported evidence',
    });
    expect(result.title).toBe('Reported title');
    expect(result.problem).toBe('Reported evidence');
    expect(result.steps.join(' ')).toContain('accessibility specialist');
    expect(result.steps.join(' ')).toContain('does not establish compliance');
  });
});
