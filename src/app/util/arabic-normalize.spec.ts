import { describe, expect, it } from 'vitest';
import { arabicIncludes, arabicSearch, normalizeArabic } from './arabic-normalize';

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

describe('arabicSearch', () => {
  /** The text with each highlighted part in [ ]. */
  const marked = (text: string, query: string) =>
    arabicSearch(text, query)
      .parts.map((p) => (p.hit ? `[${p.text}]` : p.text))
      .join('');

  it('marks the match in the original spelling, whatever form of alef, ة/ه or ى/ي was typed', () => {
    expect(marked('المخزون حسب الأصناف', 'اصناف')).toBe('المخزون حسب ال[أصناف]');
    expect(marked('جمعية بمستوى عال', 'جمعيه مستوي')).toBe('[جمعية] ب[مستوى] عال');
  });

  it('ignores a leading «ال» in the query only when three letters or more remain', () => {
    expect(marked('أصناف تحت الحد', 'الأصناف')).toBe('[أصناف] تحت الحد');
    expect(marked('مال الصندوق', 'المال')).toBe('[مال] الصندوق');
    expect(arabicSearch('أب', 'الأب').matches).toBe(false);
  });

  it('needs every word, but still marks the words it found', () => {
    expect(arabicSearch('تقرير الكفالات الشهري', 'كفالات شهري').matches).toBe(true);
    expect(arabicSearch('تقرير الكفالات الشهري', 'كفالات مخزن').matches).toBe(false);
    expect(marked('تقرير الكفالات الشهري', 'كفالات مخزن')).toBe('تقرير ال[كفالات] الشهري');
  });

  it('maps back over tashkeel, tatweel and repeated spaces, and keeps the tashkeel of the last letter', () => {
    expect(marked('  الْمَخْزُونُ   الحالـــي ', 'مخزون حالي')).toBe('  الْ[مَخْزُونُ]   ال[حالـــي] ');
  });

  it('marks every occurrence and merges the ones that overlap', () => {
    expect(marked('صنف وصنف', 'صنف')).toBe('[صنف] و[صنف]');
    expect(marked('مخزون', 'مخزو زون')).toBe('[مخزون]');
  });

  it('an empty query matches and marks nothing', () => {
    for (const q of ['', '   ', 'ـ']) {
      expect(arabicSearch('أي نص', q)).toEqual({ matches: true, parts: [{ text: 'أي نص', hit: false }] });
    }
  });
});
