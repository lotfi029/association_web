import { describe, expect, it } from 'vitest';
import { defaultExtraCharge, extraMissingFields, extraQuantityError } from './kit-extra-form';

const empty = { orderId: '', productId: null, quantity: null, quantityError: null, reason: '', reasonText: '' };

describe('kit-extra-form rules (KXW-1)', () => {
  it('lists what stops an empty submit', () => {
    expect(extraMissingFields(empty)).toEqual(['الوجبة', 'المادة', 'الكمية', 'السبب', 'شرح السبب']);
    // one meal is pre-selected: four left
    expect(extraMissingFields({ ...empty, orderId: 'o1' })).toEqual(['المادة', 'الكمية', 'السبب', 'شرح السبب']);
    expect(extraMissingFields({ orderId: 'o1', productId: 'p1', quantity: 2, quantityError: null, reason: 'Other', reasonText: 'طلب الراعي' })).toEqual([]);
  });

  it('keeps the quantity whole unless the unit allows fractions', () => {
    expect(extraQuantityError(2.5, false)).toContain('لا تقبل الكسور');
    expect(extraQuantityError(2.5, true)).toBeNull();
    expect(extraQuantityError(0, true)).toBe('الكمية أكبر من صفر.');
    expect(extraMissingFields({ ...empty, orderId: 'o', productId: 'p', quantity: 2.5, quantityError: 'x', reason: 'Other', reasonText: 'abc' })).toEqual(['الكمية']);
  });

  it('charges packaging to the kitchen overhead, everything else to the meal', () => {
    expect(defaultExtraCharge('Packaging')).toBe('KitchenOverhead');
    expect(defaultExtraCharge('RecipeShortfall')).toBe('Production');
    expect(defaultExtraCharge('')).toBe('Production');
  });
});
