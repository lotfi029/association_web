// R2W1 — copied from association_api `Finance.Contracts/Assets/AssetContracts.cs` (finance-r2 @ e761607) and the
// request records of `AssetEndpoints.cs:90-98`. `source` = AssetSource, `status` = AssetStatus, `disposalType` = DisposalType.

export interface AssetCategoryItem {
  readonly id: string;
  readonly nameAr: string;
  readonly defaultLifeYears: number;
  readonly isActive: boolean;
}

export interface AssetCategoryRequest {
  readonly nameAr: string;
  readonly defaultLifeYears: number;
}

export interface CreateAssetCommand {
  readonly source: string;
  readonly nameAr: string;
  readonly categoryId: string;
  readonly fundId: string | null;
  readonly acquiredOn: string | null;
  readonly cost: number | null;
  readonly openingDepreciation: number | null;
  readonly lifeYears: number | null;
  readonly purchaseTransactionId: string | null;
  readonly donorSupplierId: string | null;
  readonly location: string | null;
  readonly custodianEmployeeId: string | null;
  readonly notes: string | null;
}

/** `PUT /assets/{id}` (`AssetEndpoints.UpdateRequest`). */
export interface UpdateAssetRequest {
  readonly nameAr: string;
  readonly categoryId: string;
  readonly fundId: string;
  readonly acquiredOn: string;
  readonly cost: number;
  readonly openingDepreciation: number;
  readonly lifeYears: number;
  readonly location: string | null;
  readonly custodianEmployeeId: string | null;
  readonly notes: string | null;
}

export interface DisposeRequest {
  readonly date: string;
  readonly type: string;
  readonly saleTransactionId: string | null;
  readonly reason: string;
}

export interface AssetDisposalResult {
  readonly bookValue: number;
  readonly saleAmount: number | null;
  readonly gainOrLoss: number | null;
}

export interface AssetItem {
  readonly id: string;
  readonly number: string;
  readonly nameAr: string;
  readonly categoryId: string;
  readonly categoryNameAr: string;
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly source: string;
  readonly acquiredOn: string;
  readonly cost: number;
  readonly openingDepreciation: number;
  readonly lifeYears: number;
  readonly monthly: number;
  readonly accumulated: number;
  readonly bookValue: number;
  readonly lastYear: number | null;
  readonly lastMonth: number | null;
  readonly purchaseTransactionId: string | null;
  readonly purchaseNumber: string | null;
  readonly donorSupplierId: string | null;
  readonly donorNameAr: string | null;
  readonly location: string | null;
  readonly custodianEmployeeId: string | null;
  readonly custodianNameAr: string | null;
  readonly notes: string | null;
  readonly status: string;
  readonly disposedOn: string | null;
  readonly disposalType: string | null;
  readonly saleTransactionId: string | null;
  readonly disposalReason: string | null;
  readonly isActive: boolean;
}

/** `GET /assets` — totals over the whole filter (not the page); `X-Total-Count` pages `items`. */
export interface AssetRegister {
  readonly items: readonly AssetItem[];
  readonly totalCost: number;
  readonly totalAccumulated: number;
  readonly totalBookValue: number;
}

export interface AssetFilters {
  readonly categoryId?: string | null;
  readonly fundId?: string | null;
  readonly status?: string | null;
  readonly custodianId?: string | null;
  readonly search?: string | null;
  readonly page?: number | null;
  readonly pageSize?: number | null;
}

export interface AssetDepreciationRow {
  readonly year: number;
  readonly month: number;
  readonly amount: number;
  readonly accumulatedAfter: number;
  readonly runId: string;
  readonly createdAtUtc: string;
}

export interface AssetDetail {
  readonly asset: AssetItem;
  readonly depreciation: readonly AssetDepreciationRow[];
}

export interface AssetHistoryItem {
  readonly atUtc: string;
  readonly action: string;
  readonly employeeId: string | null;
  readonly employeeNameAr: string | null;
  readonly changedColumns: string | null;
  readonly oldValues: string | null;
  readonly newValues: string | null;
}

export interface DepreciationRunLine {
  readonly assetId: string;
  readonly number: string;
  readonly nameAr: string;
  readonly months: number;
  readonly amount: number;
  readonly accumulatedAfter: number;
}

export interface DepreciationRunResult {
  readonly runId: string | null;
  readonly rows: number;
  readonly total: number;
  readonly assets: readonly DepreciationRunLine[];
}

/** R2-FIX-1 A-4 `GET /assets/purchase-candidates?fundId` (Assets.Manage): approved expenses an asset may be registered
 * from (a purchase with a live reversal or already an asset is excluded); `meetsMinValue` false = below
 * `Finance.Assets.MinValue` (creating it answers 409 `Asset.BelowMinValue`). */
export interface AssetPurchaseCandidate {
  readonly transactionId: string;
  readonly number: string;
  readonly date: string;
  readonly amount: number;
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly categoryId: string | null;
  readonly categoryNameAr: string | null;
  readonly payeeText: string | null;
  readonly notes: string | null;
  readonly meetsMinValue: boolean;
}
