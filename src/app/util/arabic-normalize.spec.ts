import { describe, expect, it } from 'vitest';
import { arabicIncludes, normalizeArabic } from './arabic-normalize';

describe('normalizeArabic [W7]', () => {
  it('folds alef forms, taa marbuta and alef maqsura', () => {
    expect(normalizeArabic('أإآٱ')).toBe('اااا');
    expect(normalizeArabic('جمعية')).toBe('جمعيه');
    expect(normalizeArabic('مستوى')).toBe('مستوي');
  });

  it('strips tashkeel and tatweel, and collapses spaces', () => {
    expect(normalizeArabic('  الْمَخْزُونُ   الحالـــي ')).toBe('المخزون الحالي');
  });

  it('«اصناف» finds «الأصناف»; every word must match', () => {
    expect(arabicIncludes('المخزون حسب الأصناف', 'اصناف')).toBe(true);
    expect(arabicIncludes('تقرير الكفالات الشهري', 'كفالات شهري')).toBe(true);
    expect(arabicIncludes('تقرير الكفالات الشهري', 'كفالات مخزن')).toBe(false);
    expect(arabicIncludes('أي نص', '')).toBe(true);
  });
});
