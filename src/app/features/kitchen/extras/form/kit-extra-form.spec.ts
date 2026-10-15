import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';
import { defaultExtraCharge, extraMissingFields, extraQuantityError, extraReasonTextError, isBlockingPreviewError } from './kit-extra-form';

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

  it('K7: the reason text is 3–500 characters (inline error only once something is typed)', () => {
    expect(extraReasonTextError('')).toBeNull();
    expect(extraReasonTextError('  ab ')).toBe('شرح السبب من 3 إلى 500 حرف.');
    expect(extraReasonTextError('abc')).toBeNull();
    expect(extraReasonTextError('x'.repeat(501))).toBe('شرح السبب من 3 إلى 500 حرف.');
    expect(extraMissingFields({ orderId: 'o', productId: 'p', quantity: 1, quantityError: null, reason: 'Other', reasonText: 'x'.repeat(501) })).toEqual(['شرح السبب']);
  });

  it('K8: only a known 4xx blocks the submit', () => {
    const problem = (status: number, code: string) =>
      new HttpErrorResponse({ status, error: { status, title: code, detail: 'd' } });
    expect(isBlockingPreviewError(problem(409, 'Extra.MealNotInProduction'))).toBe(true);
    expect(isBlockingPreviewError(problem(400, 'Extra.FractionNotAllowed'))).toBe(true);
    expect(isBlockingPreviewError(problem(409, 'Something.Unknown'))).toBe(false);
    expect(isBlockingPreviewError(problem(500, 'Extra.MealNotInProduction'))).toBe(false);
    expect(isBlockingPreviewError(new HttpErrorResponse({ status: 0 }))).toBe(false);
    expect(isBlockingPreviewError(new Error('x'))).toBe(false);
  });
});
