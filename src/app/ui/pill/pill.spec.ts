import { describe, expect, it } from 'vitest';
import { PRIORITY_TONE_OPTIONS, priorityVariant } from './pill';

/** BS-W2 (W-R5): a priority's stored `colorToken` → the pill variant; anything unknown is the neutral pill. */
describe('priorityVariant (BS-W2)', () => {
  it.each([
    ['danger', 'danger'],
    ['warning', 'warning'],
    ['success', 'success'],
    ['info', 'info'],
    ['accent', 'accent'],
    ['archived', 'archived'],
    ['neutral', 'neutral'],
    [' Danger ', 'danger'],
    ['WARNING', 'warning'],
    ['red', 'neutral'],
    ['crimson', 'neutral'],
    ['', 'neutral'],
    [null, 'neutral'],
    [undefined, 'neutral'],
  ] as const)('%j → %s', (token, variant) => {
    expect(priorityVariant(token)).toBe(variant);
  });

  it('every colour option is a known tone with an Arabic name', () => {
    for (const o of PRIORITY_TONE_OPTIONS) {
      expect(priorityVariant(o.value)).toBe(o.value);
      expect(o.label).toMatch(/^[؀-ۿ ]+$/);
    }
  });
});
