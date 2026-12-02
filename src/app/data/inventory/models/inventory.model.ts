/**
 * Wire shapes for the Inventory warehouses and settings screens (API `Inventory.Contracts/{Warehouses,Settings}/*`).
 * INV3-W5: the INV2 product, category, unit and contribution-kind shapes are gone with their routes - the V3 masters
 * live in `item.model.ts`. `WarehouseSummary` is the wire shape `data/reference` already reads for `ReferenceStore`.
 */
export type { WarehouseSummary } from '@data/reference/models/master-data.model';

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
  /** KS-A1 (S1): makes the warehouse a kitchen store; changes only while it holds no stock and no open document
   * (409 `Warehouse.KitchenLinkLocked`). */
  readonly kitchenId?: string | null;
  /** KPW-9: the fund that pays for what it receives. Null on create = the default (Kitchen fund for a kitchen store,
   * General otherwise); null on update keeps the current one. */
  readonly fundId?: string | null;
}

export interface UpdateWarehouseRequest {
  /** J (R7): obsolete - a warehouse's code never changes. Never sent. */
  readonly code?: null;
  readonly nameAr: string;
  readonly warehouseType: WarehouseType;
  readonly address?: string | null;
  readonly notes?: string | null;
  /** KS-A1 (S1): makes the warehouse a kitchen store; changes only while it holds no stock and no open document
   * (409 `Warehouse.KitchenLinkLocked`). */
  readonly kitchenId?: string | null;
  /** KPW-9: the fund that pays for what it receives. Null on create = the default (Kitchen fund for a kitchen store,
   * General otherwise); null on update keeps the current one. */
  readonly fundId?: string | null;
}

/** `WarehouseKeeperItem` — `EmployeeNumber`/`FullNameAr` are resolved server-side via
 * `IEmployeeDirectory`; both fall back to `''` for a stale/deleted employee id. */
export interface WarehouseKeeperItem {
  readonly employeeId: string;
  readonly assignedOn: string;
  readonly employeeNumber: string;
  readonly fullNameAr: string;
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

/** The keys verbatim from `Inventory.Domain/SettingKeys.cs` (BS-W1: `NeedPeriodAnchor` removed with BS-A1; RVF-LOW (A7):
 * `DefaultWarehouseId` and `TransactionRetentionYears` are read by nothing - the API no longer lists them; INV3-W3:
 * `ExpiryWarningDays` - V3 has no expiry, `SettingKeys.Unused`). */
export const INVENTORY_SETTING_KEYS = {
  RequireDistributionProof: 'Inventory.RequireDistributionProof',
  AdjustmentApprovalThreshold: 'Inventory.AdjustmentApprovalThreshold',
  LowStockCheckIntervalMinutes: 'Inventory.LowStockCheckIntervalMinutes',
  /** KS-A1 (S6/D2): `Kitchen` (default) | `Inventory` | `Both` — which module operates the kitchen stores. */
  KitchenStoreManagedFrom: 'Inventory.KitchenStoreManagedFrom',
  /** KXW-4 (FR-017, C11): an extra needs approval above this value (EGP, ≥ 0) … */
  KitchenExtraApprovalLimit: 'Kitchen.ExtraApprovalLimit',
  /** … or above this percent (0–100) of the order's planned material cost. */
  KitchenExtraApprovalPercent: 'Kitchen.ExtraApprovalPercent',
} as const;

/** KS-A1 (S6): the `KitchenStoreManagedFrom` values. */
export type KitchenStoreManagedFrom = 'Kitchen' | 'Inventory' | 'Both';
