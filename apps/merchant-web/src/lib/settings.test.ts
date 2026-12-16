import { describe, expect, it } from 'vitest';
import { advanceHourChoices, formatRuleNumber, rulePercent } from './settings';

describe('store settings', () => {
  it('keeps a lead time that is not one of the usual choices', () => {
    expect(advanceHourChoices(24)).toEqual([0, 2, 4, 12, 24, 48, 72]);
    expect(advanceHourChoices(6)).toEqual([0, 2, 4, 6, 12, 24, 48, 72]);
  });

  it('writes badge numbers without rounding up to the target', () => {
    expect(formatRuleNumber('rating', 449)).toBe('4.49');
    expect(formatRuleNumber('completion', 9_499)).toBe('94.9%');
    expect(formatRuleNumber('completion', 9_500)).toBe('95%');
    expect(formatRuleNumber('delivered', 30)).toBe('30');
  });

  it('shows a full bar only for a rule that is met', () => {
    expect(rulePercent({ value: null, target: 9_500, met: false })).toBe(0);
    expect(rulePercent({ value: 9_499, target: 9_500, met: false })).toBe(99);
    expect(rulePercent({ value: 9_800, target: 9_500, met: true })).toBe(100);
  });
});
