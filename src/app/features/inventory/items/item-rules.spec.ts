import { describe, expect, it } from 'vitest';
import { ITEM_KIND_LABELS, UOM_SOURCE_LABELS, createItemProblem, hasUnitAttribute, itemListParams, variantSelection } from './item-rules';

const base = { search: '', groupId: '', includeSubgroups: true, kind: 'all' as const, includeInactive: false, templateId: '' };

describe('INV3-W3 item rules', () => {
  it('the list query: kind segment → kind, group with sub-groups, nothing for the defaults', () => {
    expect(itemListParams(base)).toEqual({});
    expect(itemListParams({ ...base, kind: 'templates' })).toEqual({ kind: 'Template' });
    expect(itemListParams({ ...base, kind: 'plain', search: 'رز' })).toEqual({ kind: 'Plain', search: 'رز' });
    expect(itemListParams({ ...base, groupId: 'g1', includeSubgroups: false })).toEqual({ groupId: 'g1', includeSubgroups: false });
    expect(itemListParams({ ...base, includeInactive: true })).toEqual({ includeInactive: true });
  });

  it("a template's variants: templateId alone (the kind segment and the group are ignored)", () => {
    expect(itemListParams({ ...base, templateId: 't1', kind: 'plain', groupId: 'g1' })).toEqual({ templateId: 't1' });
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
    expect(Object.values(ITEM_KIND_LABELS)).toEqual(['عادي', 'قالب', 'متغير']);
    expect(UOM_SOURCE_LABELS.Item).toBe('خاصة بالصنف');
    expect(UOM_SOURCE_LABELS.Reverse).toBe('عكس تحويل عام');
  });
});

describe('INV3-UA create rules', () => {
  const attrs = [
    { id: 'brand', isUnit: false },
    { id: 'pack', isUnit: true },
    { id: 'size', isUnit: true },
  ];
  const base = { isTemplate: true, attributeIds: ['brand', 'pack'], isLendable: false, defaultLoanDays: null, stockUnitAllowsFractions: false };

  it('one unit attribute is fine, two are refused', () => {
    expect(createItemProblem(base, attrs)).toBeNull();
    expect(createItemProblem({ ...base, attributeIds: ['pack', 'size'] }, attrs)).toBe('اختر سمة وحدة قياس واحدة فقط للقالب.');
    expect(hasUnitAttribute(['brand', 'pack'], attrs)).toBe(true);
    expect(hasUnitAttribute(['brand'], attrs)).toBe(false);
  });

  it('a plain item ignores attribute ids', () => {
    expect(createItemProblem({ ...base, isTemplate: false, attributeIds: ['pack', 'size'] }, attrs)).toBeNull();
  });

  it('lendable: days 1..3650 and a whole stock unit', () => {
    const lend = { ...base, isLendable: true, defaultLoanDays: 30 };
    expect(createItemProblem(lend, attrs)).toBeNull();
    expect(createItemProblem({ ...lend, defaultLoanDays: null }, attrs)).toBe('مدة الإعارة الافتراضية من 1 إلى 3650 يومًا.');
    expect(createItemProblem({ ...lend, defaultLoanDays: 0 }, attrs)).toBe('مدة الإعارة الافتراضية من 1 إلى 3650 يومًا.');
    expect(createItemProblem({ ...lend, defaultLoanDays: 3651 }, attrs)).toBe('مدة الإعارة الافتراضية من 1 إلى 3650 يومًا.');
    expect(createItemProblem({ ...lend, stockUnitAllowsFractions: true }, attrs)).toBe('وحدة مخزون صنف الإعارة يجب ألا تقبل الكسور.');
  });
});
