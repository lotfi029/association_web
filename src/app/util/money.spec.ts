import { describe, expect, it } from 'vitest';
import { isMoney } from './money';

/** CR-WEB WEBF-4: two decimals, compared with a tolerance. */
describe('isMoney', () => {
  it('accepts amounts whose ×100 is not an exact float', () => {
    for (const v of [19.99, 4.35, 1.15, 0.1, 0.29, 1234567.89]) expect(isMoney(v)).toBe(true);
    expect(Math.round(1.15 * 100) !== 1.15 * 100).toBe(true); // why the old check failed
  });

  it('rejects three decimals, negatives, NaN and null', () => {
    for (const v of [1.155, 0.001, -1, Number.NaN, null, undefined]) expect(isMoney(v as number)).toBe(false);
  });

  it('zero only when allowed', () => {
    expect(isMoney(0)).toBe(true);
    expect(isMoney(0, false)).toBe(false);
  });
});
