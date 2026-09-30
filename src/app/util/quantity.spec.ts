import { describe, expect, it } from 'vitest';
import { quantityError, quantityRules, wholeNumberError, WHOLE_NUMBER_RULES } from './quantity';

describe('quantity rules (W1 G5)', () => {
  it('steps by 1 for a whole unit and by 0.001 otherwise', () => {
    expect(quantityRules(false)).toEqual({ step: 1, minValue: 0 });
    expect(quantityRules(true).step).toBe(0.001);
    expect(quantityRules(undefined).step).toBe(0.001);
    expect(WHOLE_NUMBER_RULES.step).toBe(1);
  });

  it('refuses a fraction on a whole unit, empty and non-positive values', () => {
    expect(quantityError(2.5, false)).toContain('لا تقبل الكسور');
    expect(quantityError(2.5, true)).toBeNull();
    expect(quantityError(3, false)).toBeNull();
    expect(quantityError(null, true)).toBe('الكمية مطلوبة.');
    expect(quantityError(0, true)).toContain('أكبر من صفر');
    expect(quantityError(0, true, { allowZero: true })).toBeNull();
    expect(quantityError(-1, true, { allowZero: true })).toContain('سالبة');
  });

  it('keeps integer-only fields whole', () => {
    expect(wholeNumberError(1.5, { label: 'عدد الحصص' })).toContain('عددًا صحيحًا');
    expect(wholeNumberError(10)).toBeNull();
    expect(wholeNumberError(null, { label: 'عدد الحصص' })).toBe('عدد الحصص مطلوب.');
  });
});
