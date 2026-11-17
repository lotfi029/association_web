import type { ItemKindFilter, ResolvableUom } from '@data/inventory/models/item.model';
import type { ItemSummary } from '@data/inventory/models/item.model';

/** INV3-W3. The item kinds as the screens say them (web-only: no API CSV carries them). */
export const ITEM_KIND_LABELS: Readonly<Record<ItemSummary['kind'], string>> = {
  Plain: 'عادي',
  Template: 'قالب',
  Variant: 'متغير',
};

/** Where a line unit's factor comes from (`GET /items/{id}/uoms` `source`, ERD §3 lookup order). */
export const UOM_SOURCE_LABELS: Readonly<Record<ResolvableUom['source'], string>> = {
  Stock: 'وحدة المخزون',
  Item: 'خاصة بالصنف',
  Global: 'تحويل عام',
  Reverse: 'عكس تحويل عام',
};

export interface ItemListFilters {
  readonly search: string;
  readonly groupId: string;
  readonly includeSubgroups: boolean;
  readonly kind: 'all' | 'templates' | 'plain';
  readonly includeInactive: boolean;
  readonly templateId: string;
}

/**
 * The list's query (without paging). A template's variants are listed by `templateId` alone (the kind segment is
 * ignored there); «القوالب ومتغيراتها» lists templates (a template row opens its variants), «أصناف عادية» plain items,
 * «الكل» every kind (the API has no "plain + templates" filter).
 */
export function itemListParams(f: ItemListFilters): Record<string, string | boolean> {
  const p: Record<string, string | boolean> = {};
  if (f.search) p['search'] = f.search;
  if (f.includeInactive) p['includeInactive'] = true;
  if (f.templateId) {
    p['templateId'] = f.templateId;
    return p;
  }
  if (f.groupId) {
    p['groupId'] = f.groupId;
    p['includeSubgroups'] = f.includeSubgroups;
  }
  const kind: ItemKindFilter | undefined = f.kind === 'templates' ? 'Template' : f.kind === 'plain' ? 'Plain' : undefined;
  if (kind) p['kind'] = kind;
  return p;
}

/** The variants dialog's default selection: every combination that doesn't exist yet. */
export function variantSelection(rows: readonly { readonly variantKey: string; readonly exists: boolean }[]): ReadonlySet<string> {
  return new Set(rows.filter((r) => !r.exists).map((r) => r.variantKey));
}

/** INV3-UA: what the create form needs to know about a picked attribute and a unit. */
export interface CreateRuleAttribute {
  readonly id: string;
  readonly isUnit: boolean;
}

export interface CreateRuleInput {
  readonly isTemplate: boolean;
  readonly attributeIds: readonly string[];
  readonly isLendable: boolean;
  readonly defaultLoanDays: number | null;
  /** The chosen stock unit takes fractions. */
  readonly stockUnitAllowsFractions: boolean;
}

/** The template names a unit attribute (its variants take their units from it - U5/U6). */
export function hasUnitAttribute(attributeIds: readonly string[], attributes: readonly CreateRuleAttribute[]): boolean {
  const picked = new Set(attributeIds);
  return attributes.some((a) => a.isUnit && picked.has(a.id));
}

/**
 * The create form's own checks, before any request (the API checks the same - U4, L1, L3): at most one unit attribute,
 * loan days 1..3650 when lendable, a lending item's stock unit takes no fractions. Null = nothing to say.
 */
export function createItemProblem(f: CreateRuleInput, attributes: readonly CreateRuleAttribute[]): string | null {
  if (f.isTemplate) {
    const picked = new Set(f.attributeIds);
    if (attributes.filter((a) => a.isUnit && picked.has(a.id)).length > 1) return 'اختر سمة وحدة قياس واحدة فقط للقالب.';
  }
  if (f.isLendable) {
    const d = f.defaultLoanDays;
    if (d === null || !Number.isInteger(d) || d < 1 || d > 3650) return 'مدة الإعارة الافتراضية من 1 إلى 3650 يومًا.';
    if (f.stockUnitAllowsFractions) return 'وحدة مخزون صنف الإعارة يجب ألا تقبل الكسور.';
  }
  return null;
}
