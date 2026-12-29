import type { ResolvableUom } from '@data/inventory/models/item.model';
import type { ItemSummary } from '@data/inventory/models/item.model';

/** INV3-W3. The item kinds as the screens say them (web-only: no API CSV carries them). */
export const ITEM_KIND_LABELS: Readonly<Record<ItemSummary['kind'], string>> = {
  Plain: 'عادي',
  Template: 'بمتغيرات',
  Variant: 'متغير',
};

/** Where a line unit's factor comes from (`GET /items/{id}/uoms` `source`, ERD §3 lookup order). */
export const UOM_SOURCE_LABELS: Readonly<Record<ResolvableUom['source'], string>> = {
  Stock: 'وحدة المخزون',
  Item: 'خاصة بالصنف',
  Global: 'تحويل عام',
  Reverse: 'عكس تحويل عام',
};

/** The ready lists of «الأصناف», in the address as `?list=`. */
export const ITEM_LISTS = ['all', 'low', 'lend', 'off'] as const;
export type ItemListKey = (typeof ITEM_LISTS)[number];

export interface ItemListFilters {
  readonly search: string;
  readonly groupId: string;
  readonly includeSubgroups: boolean;
  /** «له متغيرات» or «بلا متغيرات»; `''` = both. */
  readonly kind: '' | 'templates' | 'plain';
}

/** What each ready list asks for. The lending items take the stopped ones too: their devices may still be with families. */
const LIST_PARAMS: Readonly<Record<ItemListKey, Readonly<Record<string, boolean>>>> = {
  all: { active: true },
  low: { active: true, belowMinimum: true },
  lend: { lendable: true, includeInactive: true },
  off: { active: false },
};

/** The query of one ready list (without paging). An item with variants is one row, never its variants (`kind=Main`). */
export function itemListParams(list: ItemListKey, f: ItemListFilters): Record<string, string | boolean> {
  return {
    ...LIST_PARAMS[list],
    kind: f.kind === 'templates' ? 'Template' : f.kind === 'plain' ? 'Plain' : 'Main',
    ...(f.search ? { search: f.search } : {}),
    ...(f.groupId ? { groupId: f.groupId, includeSubgroups: f.includeSubgroups } : {}),
  };
}

/** The variants dialog's default selection: every combination that doesn't exist yet. */
export function variantSelection(rows: readonly { readonly variantKey: string; readonly exists: boolean }[]): ReadonlySet<string> {
  return new Set(rows.filter((r) => !r.exists).map((r) => r.variantKey));
}

export interface CreateRuleInput {
  readonly isLendable: boolean;
  readonly defaultLoanDays: number | null;
  /** The chosen stock unit takes fractions. */
  readonly stockUnitAllowsFractions: boolean;
}

/** The template's attributes include a unit attribute (its variants take their units from it - U5/U6). */
export function hasUnitAttribute(attributeIds: readonly string[], attributes: readonly { readonly id: string; readonly isUnit: boolean }[]): boolean {
  const picked = new Set(attributeIds);
  return attributes.some((a) => a.isUnit && picked.has(a.id));
}

/**
 * The create form's own checks, before any request (the API checks the same - L1, L3): loan days 1..3650 when lendable,
 * a lending item's stock unit takes no fractions. Null = nothing to say.
 */
export function createItemProblem(f: CreateRuleInput): string | null {
  if (f.isLendable) {
    const d = f.defaultLoanDays;
    if (d === null || !Number.isInteger(d) || d < 1 || d > 3650) return 'مدة الإعارة الافتراضية من 1 إلى 3650 يومًا.';
    if (f.stockUnitAllowsFractions) return 'وحدة مخزون صنف الإعارة يجب ألا تقبل الكسور.';
  }
  return null;
}
