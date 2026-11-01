/**
 * M0. Wire shapes for the 9 read-only reference endpoints added by the API's companion session
 * ("B1", `accosiation_api` branch `web-support-b1`) — pinned contracts, read from
 * `docs/WEB-MODULES-PLAN.md` §2 (B1) and confirmed against the endpoint list the M0 brief handed
 * down. **Not yet re-verified against the branch's actual source** (`web-support-b1` did not
 * exist in the sibling repo at the time this file was written — see PROGRESS.md's M0 entry for
 * the exact poll history). Field casing follows this repo's own existing convention (camelCase —
 * confirmed live against `EmployeeListItem`/`DepartmentSummary` etc. in
 * `features/employees/models/employee.model.ts`, which the API serializes with a camelCase JSON
 * policy despite its C# properties being PascalCase), not the PascalCase the brief's own prose
 * used to describe the C# record shape. Re-confirm every field name here the first time a real
 * `web-support-b1` response is captured.
 */

/** `EmployeeLookupItem` — the keeper/staff candidate pickers and the two employee-name
 * resolution lookups all return this same shape. */
/**
 * W0 (web chain, R1). `GET /api/suppliers/lookup` — `Suppliers.Contracts/Suppliers/SupplierContracts.cs`
 * `SupplierLookupItem(Guid Id, string NameAr, string SupplierType, bool IsActive)`: the slim picker row (no
 * contact or tax details). Gated on any of `Inventory.Suppliers.View`, `Kitchen.Store.View`,
 * `Finance.Transactions.Create`, `Finance.Sponsorships.View`. `ids` mode also returns inactive suppliers.
 */
export interface SupplierLookupItem {
  readonly id: string;
  readonly nameAr: string;
  /** `DonorIndividual` | `DonorOrganisation` | `Vendor` | … (the API's enum name). */
  readonly supplierType: string;
  readonly isActive: boolean;
}

/** W1 (G1). The fields of `Kitchen.Contracts` `MealBatchSummary` (`GET /api/meal-batches/{id}`) a batch label needs. */
export interface ReferenceMealBatch {
  readonly id: string;
  readonly mealId: string;
  readonly producedAtUtc: string;
  readonly useByUtc: string;
  readonly remainingQty: number;
}

/** W1 (M9.5 G7). One row of `GET /api/inventory/batches` (`Inventory.Contracts/Stock/StockContracts.cs` `BatchListRow`),
 * the fields a batch label needs. `batchNumber` is `(none)` for an untracked product's implicit batch. */
export interface ReferenceBatch {
  readonly batchId: string;
  readonly productId: string;
  readonly batchNumber: string;
  readonly expiryDate: string | null;
  /** W2: the batch's supplier/donor — null for the association's own (unattributed) stock. */
  readonly supplierId?: string | null;
}

export interface ReferenceBatchPage {
  readonly items: readonly ReferenceBatch[];
  readonly totalCount: number;
}

export interface EmployeeLookupItem {
  readonly id: string;
  readonly employeeNumber: string;
  readonly fullNameAr: string;
  readonly isActive: boolean;
}

/** `ProductLookupItem` — `GET /api/kitchen/lookups/products`. */
export interface ProductLookupItem {
  readonly id: string;
  readonly sku: string;
  readonly nameAr: string;
  readonly unitNameAr: string;
  readonly allowsFractions: boolean;
  readonly isActive: boolean;
}

/** `WarehouseLookupItem` — `GET /api/kitchen/lookups/warehouses`. */
export interface WarehouseLookupItem {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly isActive: boolean;
}

/** `BeneficiaryLookupItem` — `GET /api/kitchen/lookups/beneficiaries`. */
export interface BeneficiaryLookupItem {
  readonly id: string;
  readonly number: string;
  readonly fullNameAr: string;
  readonly isActive: boolean;
  /** FC A1: the family is «موقوفة» - still allowed; the picker warns. */
  readonly isSuspended?: boolean;
}

/** `ScopeItem` — one row of `MyWarehouseScope.warehouses` / `MyKitchenScope.kitchens`. `code` is
 * `null` for kitchen items (kitchens have no code, unlike warehouses). `canOperate` (B1.1,
 * per-item operate scope, review R3) is always sent by the API now — true when the caller holds
 * the `*.OperateAll` permission, or keeps/staffs this specific item. */
export interface ScopeItem {
  readonly id: string;
  readonly code: string | null;
  readonly nameAr: string;
  readonly isActive: boolean;
  readonly canOperate: boolean;
  /** KS-A1 (warehouses/mine only): the warehouse is a kitchen's own store. W2: never offered as a beneficiary
   * distribution warehouse (`Distribution.WarehouseIsKitchenStore`). Absent on kitchen scope items. */
  readonly isKitchenStore?: boolean;
}

/** `GET /api/inventory/warehouses/mine` — any authenticated caller. */
export interface MyWarehouseScope {
  readonly hasAll: boolean;
  readonly canOperateAll: boolean;
  readonly warehouses: readonly ScopeItem[];
}

/** `GET /api/kitchens/mine` — any authenticated caller. */
export interface MyKitchenScope {
  readonly hasAll: boolean;
  readonly canOperateAll: boolean;
  readonly kitchens: readonly ScopeItem[];
}
