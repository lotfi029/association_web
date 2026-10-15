/**
 * M1. Wire shapes for the Inventory master-data screens (products, categories, units, warehouses,
 * contribution kinds, settings), read verbatim from `accosiation_api`'s
 * `Inventory.Contracts/{Products,Categories,Units,Warehouses,ContributionKinds,Settings}/*Contracts.cs`
 * and their `Infrastructure/Endpoints/*Endpoints.cs`. The four read-only summary shapes
 * (`ProductSummary`/`CategorySummary`/`UnitOfMeasureSummary`/`WarehouseSummary`) are the exact same
 * wire shape `data/reference`'s `MasterDataApiService` already reads for `ReferenceStore` — reused
 * from there rather than redeclared, per the `data -> data/reference` boundary carve-out.
 */
export type {
  CategorySummary,
  ProductSummary,
  UnitOfMeasureSummary,
  WarehouseSummary,
} from '@data/reference/models/master-data.model';

/** `WarehouseType` (`Inventory.Domain/Enums/WarehouseType.cs`) — travels as its enum name string,
 * never a numeric code. */
export type WarehouseType = 'Main' | 'Branch' | 'ColdStorage' | 'Other';

/** KS-A1 (S2): `GET /api/inventory/warehouses?kind=` — Main (the API's default) | Kitchen | All. */
export type WarehouseKind = 'Main' | 'Kitchen' | 'All';

/** `NeedPeriodAnchor` (`Inventory.Domain/Enums/NeedPeriodAnchor.cs`) — the `Inventory.NeedPeriodAnchor`
 * setting's enum value. */
export type NeedPeriodAnchor = 'Calendar' | 'Rolling';

export interface CreateProductCommand {
  readonly sku?: string | null;
  readonly nameAr: string;
  readonly nameEn?: string | null;
  readonly categoryId: string;
  readonly unitOfMeasureId: string;
  readonly isBatchTracked: boolean;
  readonly shelfLifeDays?: number | null;
  readonly description?: string | null;
}

/** PUT `/api/inventory/products/{id}` — `sku`/`isBatchTracked` are immutable once created, so
 * neither field is part of this request (unlike `CreateProductCommand`). */
export interface UpdateProductRequest {
  readonly nameAr: string;
  readonly nameEn?: string | null;
  readonly categoryId: string;
  readonly unitOfMeasureId: string;
  readonly shelfLifeDays?: number | null;
  readonly description?: string | null;
}

/** `MinimumStockLevelItem` — `GET /api/inventory/products/{id}/minimum-stock-levels`. */
export interface MinimumStockLevelItem {
  readonly productId: string;
  readonly warehouseId: string;
  readonly minimumQuantity: number;
}

export interface CreateCategoryCommand {
  readonly nameAr: string;
  readonly nameEn?: string | null;
  readonly parentCategoryId?: string | null;
}

export interface UpdateCategoryRequest {
  readonly nameAr: string;
  readonly nameEn?: string | null;
  readonly parentCategoryId?: string | null;
}

export interface CreateUnitOfMeasureCommand {
  readonly nameAr: string;
  readonly nameEn?: string | null;
  readonly symbol?: string | null;
  readonly allowsFractions: boolean;
}

export interface UpdateUnitRequest {
  readonly nameAr: string;
  readonly nameEn?: string | null;
  readonly symbol?: string | null;
  readonly allowsFractions: boolean;
}

export interface CreateWarehouseCommand {
  readonly code: string;
  readonly nameAr: string;
  readonly nameEn?: string | null;
  readonly warehouseType: WarehouseType;
  readonly address?: string | null;
  readonly notes?: string | null;
  /** KS-A1 (S1): makes the warehouse a kitchen store; changes only while it holds no stock and no open document
   * (409 `Warehouse.KitchenLinkLocked`). */
  readonly kitchenId?: string | null;
}

export interface UpdateWarehouseRequest {
  readonly code: string;
  readonly nameAr: string;
  readonly nameEn?: string | null;
  readonly warehouseType: WarehouseType;
  readonly address?: string | null;
  readonly notes?: string | null;
  /** KS-A1 (S1): makes the warehouse a kitchen store; changes only while it holds no stock and no open document
   * (409 `Warehouse.KitchenLinkLocked`). */
  readonly kitchenId?: string | null;
}

/** `WarehouseKeeperItem` — `EmployeeNumber`/`FullNameAr` are resolved server-side via
 * `IEmployeeDirectory`; both fall back to `''` for a stale/deleted employee id. */
export interface WarehouseKeeperItem {
  readonly employeeId: string;
  readonly assignedOn: string;
  readonly employeeNumber: string;
  readonly fullNameAr: string;
}

export interface ContributionKindSummary {
  readonly id: string;
  readonly nameAr: string;
  readonly nameEn: string | null;
  readonly routesToInventory: boolean;
  readonly isActive: boolean;
}

/** M9 F5/R6 (B1.2-1): the role-safe `/api/inventory/lookups/contribution-kinds` echo carries no
 * `nameEn`/`routesToInventory` — `ContributionKindLookupItem` in `ContributionKindLookupContracts.cs`. */
export interface ContributionKindLookupItem {
  readonly id: string;
  readonly nameAr: string;
  readonly isActive: boolean;
}

export interface CreateContributionKindCommand {
  readonly nameAr: string;
  readonly nameEn?: string | null;
  readonly routesToInventory: boolean;
}

/** PUT `/api/inventory/contribution-kinds/{id}` — unlike Products/Categories/Units/Warehouses,
 * Contribution Kinds has no separate `/active` route; `isActive` travels directly on the update. */
export interface UpdateContributionKindRequest {
  readonly nameAr: string;
  readonly nameEn?: string | null;
  readonly isActive: boolean;
}

/** `InventorySettingItem` — `value` is always a plain string on the wire regardless of the
 * setting's logical type (bool/number/enum/warehouse-id); `category` is always `"Inventory"` for
 * every one of the 7 rows. */
export interface InventorySettingItem {
  readonly key: string;
  readonly value: string;
  readonly category: string;
  readonly description: string | null;
}

/** The 7 keys verbatim from `Inventory.Domain/SettingKeys.cs`. `DefaultWarehouseId`'s value is
 * either a real warehouse id or the literal sentinel `"(none)"` for "no default". */
export const INVENTORY_SETTING_KEYS = {
  NeedPeriodAnchor: 'Inventory.NeedPeriodAnchor',
  ExpiryWarningDays: 'Inventory.ExpiryWarningDays',
  RequireDistributionProof: 'Inventory.RequireDistributionProof',
  AdjustmentApprovalThreshold: 'Inventory.AdjustmentApprovalThreshold',
  LowStockCheckIntervalMinutes: 'Inventory.LowStockCheckIntervalMinutes',
  DefaultWarehouseId: 'Inventory.DefaultWarehouseId',
  TransactionRetentionYears: 'Inventory.TransactionRetentionYears',
  /** KS-A1 (S6/D2): `Kitchen` (default) | `Inventory` | `Both` — which module operates the kitchen stores. */
  KitchenStoreManagedFrom: 'Inventory.KitchenStoreManagedFrom',
  /** KXW-4 (FR-017, C11): an extra needs approval above this value (EGP, ≥ 0) … */
  KitchenExtraApprovalLimit: 'Kitchen.ExtraApprovalLimit',
  /** … or above this percent (0–100) of the order's planned material cost. */
  KitchenExtraApprovalPercent: 'Kitchen.ExtraApprovalPercent',
} as const;

/** KS-A1 (S6): the `KitchenStoreManagedFrom` values. */
export type KitchenStoreManagedFrom = 'Kitchen' | 'Inventory' | 'Both';

export const NO_DEFAULT_WAREHOUSE = '(none)';
