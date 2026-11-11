/**
 * INV2-S8. The stock count (a periodic or reason count, or an opening balance) — read verbatim from
 * `Inventory.Contracts/StockCounts/StockCountContracts.cs` (INV2 plan §2.6). Reason and status travel as their enum
 * names; `allowedActions` decides the buttons.
 */

/** `CountReason`. `TransitLoss` is system only (never picked); `Opening` belongs to an opening count only. */
export type CountReason = 'Damaged' | 'Lost' | 'Expired' | 'Periodic' | 'DataEntry' | 'TransitLoss' | 'Other' | 'Opening';

export type StockCountStatus = 'Draft' | 'Submitted' | 'Cancelled';

export type StockCountAction = 'Edit' | 'Delete' | 'Submit' | 'Cancel';

/** `CreateStockCountCommand` — creating loads the snapshot (every non-zero row; an opening count lists every active
 * product with a zero row too). An opening count's reason is always `Opening`. */
export interface CreateStockCountRequest {
  readonly warehouseId: string;
  readonly countDate: string;
  readonly isOpening: boolean;
  readonly reason: CountReason;
  readonly reasonText: string | null;
  readonly notes: string | null;
}

export interface StockCountCreated {
  readonly id: string;
  readonly number: string;
  readonly status: StockCountStatus;
}

/** `StockCountLineInput`: set a row (`itemId`) or add one (`productId`, `batchId` null for an untracked product or a
 * new opening batch). `countedQuantity` null = not counted (left out at submit). The last four are opening rows only. */
export interface StockCountLineInput {
  readonly itemId: string | null;
  readonly productId: string | null;
  readonly batchId: string | null;
  readonly countedQuantity: number | null;
  readonly unitValue?: number | null;
  readonly supplierId?: string | null;
  readonly batchNumber?: string | null;
  readonly expiryDate?: string | null;
  /** UOM: an added row's unit; null = the named batch's unit, else the item's default. */
  readonly unitOfMeasureId?: string | null;
}

/** `PUT /api/inventory/stock-counts/{id}` body (Draft only). */
export interface UpdateStockCountRequest {
  readonly countDate: string;
  readonly reason: CountReason;
  readonly reasonText: string | null;
  readonly notes: string | null;
  readonly lines: readonly StockCountLineInput[];
  readonly removeItemIds: readonly string[] | null;
}

export interface StockCountSummary {
  readonly id: string;
  readonly number: string;
  readonly warehouseId: string;
  readonly countDate: string;
  readonly isOpening: boolean;
  readonly reason: CountReason;
  readonly status: StockCountStatus;
  readonly lineCount: number;
  readonly countedLines: number;
  readonly totalDifference: number;
  readonly createdByEmployeeId: string;
  readonly createdAtUtc: string;
}

export interface StockCountPage {
  readonly items: readonly StockCountSummary[];
  readonly totalCount: number;
}

/** `GET /api/inventory/stock-counts` filters; `page` 1-based, `pageSize` ≤ 200. */
export interface StockCountFilters {
  readonly warehouseId?: string | null;
  readonly status?: string | null;
  readonly isOpening?: boolean | null;
  readonly fromDate?: string | null;
  readonly toDate?: string | null;
  readonly q?: string | null;
  readonly page?: number;
  readonly pageSize?: number;
}

export interface StockCountItemDetail {
  readonly id: string;
  readonly productId: string;
  readonly batchId: string | null;
  readonly batchLabel: string | null;
  readonly batchExpiry: string | null;
  readonly systemQuantity: number;
  readonly countedQuantity: number | null;
  readonly difference: number;
  readonly unitValue: number | null;
  readonly supplierId: string | null;
  readonly batchNumber: string | null;
  readonly expiryDate: string | null;
  /** UOM: the line's/row's own unit (a balance is per item AND unit). */
  readonly unitOfMeasureId?: string | null;
  readonly unitNameAr?: string | null;
  readonly allowsFractions?: boolean | null;
}

export interface StockCountLedgerRow {
  readonly id: string;
  readonly productId: string;
  readonly batchId: string;
  readonly quantity: number;
  readonly transactionType: string;
  readonly transactionDate: string;
}

export interface StockCountDetail {
  readonly id: string;
  readonly number: string;
  readonly warehouseId: string;
  readonly countDate: string;
  readonly isOpening: boolean;
  readonly reason: CountReason;
  readonly reasonText: string | null;
  readonly status: StockCountStatus;
  readonly notes: string | null;
  readonly createdByEmployeeId: string;
  readonly submittedByEmployeeId: string | null;
  readonly submittedAtUtc: string | null;
  readonly cancelledByEmployeeId: string | null;
  readonly cancelledAtUtc: string | null;
  readonly cancelReason: string | null;
  /** The threshold needs a second confirmer: the creator can't submit (the server's 409 says so). */
  readonly needsSecondConfirmer: boolean;
  readonly items: readonly StockCountItemDetail[];
  readonly ledger: readonly StockCountLedgerRow[];
  readonly allowedActions: readonly StockCountAction[];
}
