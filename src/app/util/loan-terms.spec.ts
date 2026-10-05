import { describe, expect, it } from 'vitest';
import { productTerms, round2 } from './loan-terms';

describe('productTerms (R2W1, the API LoanMath rounding)', () => {
  it('12,000 / 10 % / 12 → net 10,800, installment 900, last 900', () => {
    expect(productTerms(12000, 0.1, 12)).toEqual({ discountAmount: 1200, netDue: 10800, installment: 900, lastInstallment: 900 });
  });

  it('10,000 / 0 % / 12 → installment 833.33, the last absorbs the rounding: 833.37', () => {
    expect(productTerms(10000, 0, 12)).toEqual({ discountAmount: 0, netDue: 10000, installment: 833.33, lastInstallment: 833.37 });
  });

  it('rounds half away from zero', () => {
    expect(round2(0.125)).toBe(0.13);
    expect(round2(-0.125)).toBe(-0.13);
    expect(round2(2.675)).toBe(2.68);
  });

  it('refuses an invalid type (months 0 / 121, no amount, rate > 100 %)', () => {
    expect(productTerms(1000, 0, 0)).toBeNull();
    expect(productTerms(1000, 0, 121)).toBeNull();
    expect(productTerms(null, 0, 12)).toBeNull();
    expect(productTerms(1000, 1.5, 12)).toBeNull();
  });
});
