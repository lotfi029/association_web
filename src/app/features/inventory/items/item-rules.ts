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

/** What is wrong with one «حد الطلب», as the API checks it (`SetReorderLevelValidator`); null when it can be saved. */
export function levelProblem(minQty: number): string | null {
  const thousandths = minQty * 1000;
  const fits = minQty >= 0 && minQty <= 1_000_000_000 && Math.abs(thousandths - Math.round(thousandths)) < 1e-6 * Math.max(1, minQty);
  return fits ? null : 'اكتب رقمًا من صفر فأكثر، بثلاث خانات عشرية على الأكثر.';
}

/** The variants dialog's default selection: every combination that doesn't exist yet. */
export function variantSelection(rows: readonly { readonly variantKey: string; readonly exists: boolean }[]): ReadonlySet<string> {
  return new Set(rows.filter((r) => !r.exists).map((r) => r.variantKey));
}

/** The fields of an item's form; what is wrong is said beside the one it is about. */
export type ItemField = 'nameAr' | 'itemGroupId' | 'stockUomId' | 'loanDays' | 'attributeIds' | 'code' | 'description';

/** The field each refusal of the API is about: its error codes (`ItemErrors.cs`), and the properties its own checks name. */
export const ITEM_REFUSALS: Readonly<Record<string, ItemField>> = {
  NameAr: 'nameAr',
  ItemGroupId: 'itemGroupId',
  'Item.GroupNotFound': 'itemGroupId',
  StockUomId: 'stockUomId',
  'Item.UomNotFound': 'stockUomId',
  'Item.UomLocked': 'stockUomId',
  'Item.UomOpenWork': 'stockUomId',
  'Item.LendableNeedsWholeUnit': 'stockUomId',
  'ItemUom.IsStockUnit': 'stockUomId',
  DefaultLoanDays: 'loanDays',
  AttributeIds: 'attributeIds',
  'ItemAttribute.NotFound': 'attributeIds',
  'Item.UnitAttributeDuplicate': 'attributeIds',
  Code: 'code',
  'Product.SkuTaken': 'code',
  Description: 'description',
};

export interface ItemFormInput {
  readonly nameAr: string;
  readonly itemGroupId: string;
  readonly stockUomId: string;
  /** A lending item: its loan days, and whether the picked stock unit takes fractions. */
  readonly lending: { readonly loanDays: number | null; readonly unitTakesFractions: boolean } | null;
  /** The attributes of a new item with variants; null for the other kinds. */
  readonly attributeIds: readonly string[] | null;
}

/** What is wrong with the form before any request, each beside its field (the API checks the same). */
export function itemFormProblems(f: ItemFormInput): Partial<Record<ItemField, string>> {
  const days = f.lending?.loanDays ?? 0;
  return {
    ...(f.nameAr.trim() ? {} : { nameAr: 'اكتب اسم الصنف.' }),
    ...(f.itemGroupId ? {} : { itemGroupId: 'اختر القسم.' }),
    ...(!f.stockUomId ? { stockUomId: 'اختر وحدة المخزون.' } : f.lending?.unitTakesFractions ? { stockUomId: 'وحدة مخزون صنف العهدة يجب ألا تقبل الكسور.' } : {}),
    ...(f.lending && !(Number.isInteger(days) && days >= 1 && days <= 3650) ? { loanDays: 'مدة الإعارة من 1 إلى 3650 يومًا.' } : {}),
    ...(f.attributeIds?.length === 0 ? { attributeIds: 'اختر سمة واحدة على الأقل.' } : {}),
  };
}
