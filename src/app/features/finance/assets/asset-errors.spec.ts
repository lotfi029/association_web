import { monthlyDepreciation, monthsLeft } from './asset-errors';

describe('asset depreciation figures', () => {
  it('monthly = ROUND(cost ÷ (life × 12), 2)', () => {
    expect(monthlyDepreciation(18000, 3)).toBe(500);
    expect(monthlyDepreciation(10000, 3)).toBe(277.78);
    expect(monthlyDepreciation(350000, 0)).toBe(0);
  });
  it('months left counts the depreciable value only', () => {
    expect(monthsLeft(18000, 0, 3)).toBe(36);
    expect(monthsLeft(12000, 6000, 5)).toBe(30);
    expect(monthsLeft(350000, 0, 0)).toBeNull();
  });
});
