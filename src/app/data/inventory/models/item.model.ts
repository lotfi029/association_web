/**
 * INV3-W1. Inventory V3 master data, copied from API `Inventory.Contracts/Items/ItemContracts.cs`,
 * `ItemGroups/CategoryContracts.cs` and `Units/UnitOfMeasureContracts.cs` (API `inv-v3`, see `inv3-baseline.ts`), camelCase
 * on the wire. `ItemSummary` and `ItemGroupSummary` live in `data/reference/models/master-data.model.ts` (the reference
 * store reads them too) and are re-exported here.
 */
export type { ItemGroupSummary, ItemSummary, UnitOfMeasureSummary } from '@data/reference/models/master-data.model';
import type { ItemSummary } from '@data/reference/models/master-data.model';

/** `kind` filter of `GET /items`: one kind, `Stock` = every item a document line can hold (ITEM-ATTR: all kinds), or `Main` =
 * one row per item, a template standing for its variants (association_docs#235). */
export type ItemKindFilter = 'Plain' | 'Template' | 'Variant' | 'Stock' | 'Main';

export interface ItemListQuery {
  readonly search?: string;
  readonly groupId?: string;
  readonly kind?: ItemKindFilter;
  readonly templateId?: string;
  readonly lendable?: boolean;
  readonly includeInactive?: boolean;
  readonly includeSubgroups?: boolean;
  /** Only the active, or only the stopped ones, whatever `includeInactive` says. */
  readonly active?: boolean;
  /** Under «حد الطلب» in at least one warehouse, itself or a variant (`Stock.View` or `Reports.View`, else 403). */
  readonly belowMinimum?: boolean;
  /** 0-based on the wire (`OptionalPaging`); none = the whole list. */
  readonly page?: number;
  readonly pageSize?: number;
}

export interface ItemAttributeRef {
  readonly attributeId: string;
  readonly nameAr: string;
  readonly sortOrder: number;
  /** INV3-UA (U4): the template's unit attribute - each variant takes its stock unit from it. */
  readonly isUnit?: boolean;
  /** ITEM-ATTR: a variant uses it, so it can't be removed (`Item.AttributeInUse`). */
  readonly inUse?: boolean;
}

export interface ItemVariantValueRef {
  readonly attributeId: string;
  readonly attributeNameAr: string;
  readonly valueId: string;
  readonly value: string;
  readonly code: string;
}

/** A unit a line can use for the item: its factor to the stock unit and where it comes from. */
export interface ResolvableUom {
  readonly uomId: string;
  readonly nameAr: string;
  readonly factor: number;
  readonly source: 'Stock' | 'Item' | 'Global' | 'Reverse';
}

export interface ItemDetail {
  readonly item: ItemSummary;
  readonly templateAttributes: readonly ItemAttributeRef[];
  readonly variantValues: readonly ItemVariantValueRef[];
  readonly uoms: readonly ResolvableUom[];
  readonly variantCount: number;
  /** The stock unit is fixed once the item has a ledger row (`Item.UomLocked`). */
  readonly uomLocked: boolean;
  /** The lending flag is fixed once the item (or a variant of the template) has ledger rows or units. */
  readonly lendableLocked: boolean;
}

/** `POST /items`. An empty `code` is generated `ITM-00001`. A template lists the attributes its variants must set. */
export interface CreateItemCommand {
  readonly code: string | null;
  readonly nameAr: string;
  readonly itemGroupId: string;
  readonly stockUomId: string;
  /** ITEM-ATTR: there is no template flag - an item with attributes has variants. Attributes are added later. */
  readonly attributeIds: readonly string[] | null;
  readonly description: string | null;
  /** INV3-UA (L1): a plain item or template created lendable; days 1..3650, required when lendable, null otherwise. */
  readonly isLendable?: boolean;
  readonly defaultLoanDays?: number | null;
}

export interface UpdateItemRequest {
  readonly nameAr: string;
  readonly itemGroupId: string;
  readonly stockUomId: string;
  readonly description: string | null;
}

export interface VariantPreviewRow {
  readonly code: string;
  readonly nameAr: string;
  readonly variantKey: string;
  readonly valueIds: readonly string[];
  readonly exists: boolean;
  /** INV3-UA (U10): the row's stock unit - the unit value's unit, or the template's. */
  readonly stockUomId?: string;
  readonly stockUomNameAr?: string;
}

export interface ReorderLevelItem {
  readonly warehouseId: string;
  readonly minQty: number;
}

export interface ItemAttributeValueItem {
  readonly id: string;
  readonly value: string;
  readonly code: string;
  readonly sortOrder: number;
  readonly isActive: boolean;
  /** INV3-UA (U2): a unit attribute's value names its unit. */
  readonly uomId?: string | null;
  readonly uomNameAr?: string | null;
}

export interface ItemAttributeSummary {
  readonly id: string;
  readonly nameAr: string;
  readonly isActive: boolean;
  readonly values: readonly ItemAttributeValueItem[];
  /** J (D-6): server-generated «ATT-0001», read-only. */
  readonly code?: string;
  /** J (D-7): unique display order. */
  readonly sortOrder?: number;
  /** INV3-UA (U1): its values are units of measure; changes only while it has no values (`ItemAttribute.KindLocked`). */
  readonly isUnit?: boolean;
}

/** J (D-7): one row of a `PUT …/reorder` body. */
export interface ReorderItem {
  readonly id: string;
  readonly sortOrder: number;
}

export interface UomConversionItem {
  readonly id: string;
  readonly fromUomId: string;
  readonly toUomId: string;
  readonly factor: number;
}

/** `GET /uom-conversions/test` — the prototype's «جرّب التحويل». */
export interface UomConversionTest {
  readonly itemId: string;
  readonly uomId: string;
  readonly stockUomId: string;
  readonly factor: number;
  readonly source: string;
  readonly qty: number | null;
  readonly stockQty: number | null;
}

/** J (R2): one warehouse's levels of an item, in its stock unit (`GET /items/{id}/stock-levels`). */
export interface ItemStockLevel {
  readonly warehouseId: string;
  readonly warehouseCode: string;
  readonly warehouseNameAr: string;
  readonly isKitchenStore: boolean;
  readonly onHand: number;
  readonly reserved: number;
  readonly inTransit: number;
  readonly onOrder: number;
  readonly minimum: number | null;
  readonly projected: number;
  readonly belowMinimum: boolean;
  /** INV3-UA (U11): one row per (warehouse, unit) - a unit-attribute template's variants are never summed across units. */
  readonly uomId?: string | null;
  readonly uomNameAr?: string | null;
}

/** J (R4): `GET /items/{id}/connections` - kind codes OpeningBalance, PurchaseReceipt, StockIssue, StockTransfer,
 * StockAdjustment, PurchaseOrder, LendableUnit, Variant, ReorderLevel. */
export interface ItemConnection {
  readonly kind: string;
  readonly count: number;
}
