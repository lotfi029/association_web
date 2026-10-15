import { describe, expect, it } from 'vitest';
import { extraPurposeText } from './extra-purpose';

describe('extraPurposeText (KXW-4, W8)', () => {
  it('reads «إضافي · KXR_… · meal · reason» for an Extra request', () => {
    expect(extraPurposeText('Extra', { number: 'KXR_000120', mealNameAr: 'أرز بالدجاج', reasonCategory: 'RecipeShortfall' })).toBe('إضافي · KXR_000120 · أرز بالدجاج · نقص في الوصفة');
  });

  it('is null for every other request', () => {
    expect(extraPurposeText('Initial', null)).toBeNull();
    expect(extraPurposeText(undefined, undefined)).toBeNull();
    expect(extraPurposeText('Extra', null)).toBeNull();
  });
});
