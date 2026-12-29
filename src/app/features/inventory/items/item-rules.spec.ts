import { describe, expect, it } from 'vitest';
import { ITEM_KIND_LABELS, UOM_SOURCE_LABELS, itemFormProblems, itemListParams,variantSelection } from './item-rules';

const base = { search: '', groupId: '', includeSubgroups: true, kind: '' as const };

describe('INV3-W3 item rules', () => {
  it('each ready list asks for its rows, an item with variants as one', () => {
    expect(itemListParams('all', base)).toEqual({ active: true, kind: 'Main' });
    expect(itemListParams('low', base)).toEqual({ active: true, belowMinimum: true, kind: 'Main' });
    expect(itemListParams('lend', base)).toEqual({ lendable: true, includeInactive: true, kind: 'Main' });
    expect(itemListParams('off', base)).toEqual({ active: false, kind: 'Main' });
  });

  it('the search and the filters narrow every one of them', () => {
    expect(itemListParams('all', { ...base, search: 'رز', kind: 'plain' })).toEqual({ active: true, kind: 'Plain', search: 'رز' });
    expect(itemListParams('off', { ...base, groupId: 'g1', includeSubgroups: false, kind: 'templates' })).toEqual({ active: false, kind: 'Template', groupId: 'g1', includeSubgroups: false });
  });

  it('the variants dialog preselects only the combinations that do not exist yet', () => {
    const sel = variantSelection([
      { variantKey: 'a', exists: true },
      { variantKey: 'b', exists: false },
      { variantKey: 'c', exists: false },
    ]);
    expect([...sel].sort()).toEqual(['b', 'c']);
  });

  it('labels are Arabic for every kind and unit source', () => {
    expect(Object.values(ITEM_KIND_LABELS)).toEqual(['عادي', 'بمتغيرات', 'متغير']);
    expect(UOM_SOURCE_LABELS.Item).toBe('خاصة بالصنف');
    expect(UOM_SOURCE_LABELS.Reverse).toBe('عكس تحويل عام');
  });
});

describe('the form of an item: what is wrong, by its field', () => {
  const plain = { nameAr: 'سكر', itemGroupId: 'food', stockUomId: 'kg', lending: null, attributeIds: null };

  it('an item needs its name, group and stock unit, and nothing else', () => {
    expect(itemFormProblems(plain)).toEqual({});
    expect(itemFormProblems({ ...plain, nameAr: '  ', itemGroupId: '', stockUomId: '' })).toEqual({ nameAr: 'اكتب اسم الصنف.', itemGroupId: 'اختر القسم.', stockUomId: 'اختر وحدة المخزون.' });
  });

  it('a lending item: days 1..3650 and a whole stock unit', () => {
    const lend = (loanDays: number | null, unitTakesFractions = false) => itemFormProblems({ ...plain, lending: { loanDays, unitTakesFractions } });
    expect(lend(30)).toEqual({});
    expect(lend(3650)).toEqual({});
    for (const days of [null, 0, 3651, 1.5]) expect(lend(days)).toEqual({ loanDays: 'مدة الإعارة من 1 إلى 3650 يومًا.' });
    expect(lend(30, true)).toEqual({ stockUomId: 'وحدة مخزون صنف العهدة يجب ألا تقبل الكسور.' });
  });

  it('an item with variants needs an attribute', () => {
    expect(itemFormProblems({ ...plain, attributeIds: ['size'] })).toEqual({});
    expect(itemFormProblems({ ...plain, attributeIds: [] })).toEqual({ attributeIds: 'اختر سمة واحدة على الأقل.' });
  });
});
