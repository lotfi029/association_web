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
    expect(Object.values(ITEM_KIND_LABELS)).toEqual(['عادي', 'بمتغيرات', 'متغير']);
    expect(UOM_SOURCE_LABELS.Item).toBe('خاصة بالصنف');
    expect(UOM_SOURCE_LABELS.Reverse).toBe('عكس تحويل عام');
  });
});

describe('ITEM-ATTR create rules', () => {
  const base = { isLendable: false, defaultLoanDays: null, stockUnitAllowsFractions: false };

  it('a unit attribute among the picked ones', () => {
    const attrs = [
      { id: 'brand', isUnit: false },
      { id: 'pack', isUnit: true },
    ];
    expect(hasUnitAttribute(['brand', 'pack'], attrs)).toBe(true);
    expect(hasUnitAttribute(['brand'], attrs)).toBe(false);
  });

  it('a plain item has nothing to check', () => {
    expect(createItemProblem(base)).toBeNull();
  });

  it('lendable: days 1..3650 and a whole stock unit', () => {
    const lend = { ...base, isLendable: true, defaultLoanDays: 30 };
    expect(createItemProblem(lend)).toBeNull();
    expect(createItemProblem({ ...lend, defaultLoanDays: null })).toBe('مدة الإعارة الافتراضية من 1 إلى 3650 يومًا.');
    expect(createItemProblem({ ...lend, defaultLoanDays: 0 })).toBe('مدة الإعارة الافتراضية من 1 إلى 3650 يومًا.');
    expect(createItemProblem({ ...lend, defaultLoanDays: 3651 })).toBe('مدة الإعارة الافتراضية من 1 إلى 3650 يومًا.');
    expect(createItemProblem({ ...lend, stockUnitAllowsFractions: true })).toBe('وحدة مخزون صنف الإعارة يجب ألا تقبل الكسور.');
  });
});
