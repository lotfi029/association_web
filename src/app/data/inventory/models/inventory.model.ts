/**
 * Wire shapes for the Inventory warehouses and settings screens (API `Inventory.Contracts/{Warehouses,Settings}/*`).
 * INV3-W5: the INV2 product, category, unit and contribution-kind shapes are gone with their routes - the V3 masters
 * live in `item.model.ts`. `WarehouseSummary` is the wire shape `data/reference` already reads for `ReferenceStore`.
 */
export type { WarehouseSummary, WarehouseCategorySummary } from '@data/reference/models/master-data.model';

/** `WarehouseType` (`Inventory.Domain/Enums/WarehouseType.cs`) — travels as its enum name string,
 * never a numeric code. */
export type WarehouseType = 'Main' | 'Branch' | 'ColdStorage' | 'Other';

/** KS-A1 (S2): `GET /api/inventory/warehouses?kind=` — Main (the API's default) | Kitchen | All. */
export type WarehouseKind = 'Main' | 'Kitchen' | 'All';

export interface CreateWarehouseCommand {
  /** J (D-6, R7): obsolete - the server generates «WH-0001» and ignores any value. Never sent. */
  readonly code?: null;
  readonly nameAr: string;
  readonly warehouseType: WarehouseType;
  readonly address?: string | null;
  readonly notes?: string | null;
  /** D12: required - the warehouse's category. */
  readonly categoryId: string;
}

export interface UpdateWarehouseRequest {
  /** J (R7): obsolete - a warehouse's code never changes. Never sent. */
  readonly code?: null;
  readonly nameAr: string;
  readonly warehouseType: WarehouseType;
  readonly address?: string | null;
  readonly notes?: string | null;
  /** D12: required - the warehouse's category. */
  readonly categoryId: string;
}

export interface WarehouseCategoryInput {
  readonly nameAr: string;
  readonly outsideMainStock: boolean;
  readonly notes?: string | null;
}

/** `InventorySettingItem` — `value` is always a plain string on the wire regardless of the
 * setting's logical type (bool/number/warehouse-id); `category` is `Inventory`, `Lending` or `Kitchen`. */
export interface InventorySettingItem {
  readonly key: string;
  readonly value: string;
  readonly category: string;
  readonly description: string | null;
}

/** The keys the API lists and changes, verbatim from `Inventory.Domain/SettingKeys.cs`. Its `Unused` ones (the approval threshold of
 * an adjustment among them) answer 404. */
export const INVENTORY_SETTING_KEYS = {
  /** The warehouse every need starts with (a warehouse id or `(none)`). */
  DefaultWarehouseId: 'Inventory.DefaultWarehouseId',
  RequireDistributionProof: 'Inventory.RequireDistributionProof',
  LendingDefaultPeriodDays: 'Lending.DefaultPeriodDays',
  LendingDueSoonDays: 'Lending.DueSoonDays',
  LendingOpenFollowUpDays: 'Lending.OpenFollowUpDays',
  LendingPledgeRequired: 'Lending.PledgeRequired',
  /** What a meal should cost (EGP), or `(none)`: the kitchen's home and its summary compare with it. */
  KitchenMealCostTarget: 'Kitchen.MealCostTarget',
} as const;

/** The bounds the API keeps for the days of lending (`UpdateInventorySetting.cs`), wherever they are changed. */
export const LENDING_DAYS_BOUNDS = {
  [INVENTORY_SETTING_KEYS.LendingDefaultPeriodDays]: { min: 1, max: 3650 },
  [INVENTORY_SETTING_KEYS.LendingDueSoonDays]: { min: 0, max: 365 },
  [INVENTORY_SETTING_KEYS.LendingOpenFollowUpDays]: { min: 1, max: 3650 },
} as const;

