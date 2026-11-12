/**
 * M5. `GET /api/inventory/transactions` — read verbatim from
 * `Inventory.Contracts/Reports/ReportContracts.cs` and
 * `Inventory.Infrastructure/Endpoints/StockEndpoints.cs`. This is `Inventory.Reports.View`'s own
 * `GetStockMovementReportQuery` reused under a different permission (`Inventory.Transactions.View`)
 * so a plain keeper can see their own warehouse's ledger without needing the broader Reports grant.
 */
export type StockTransactionType =
  | 'Receipt' | 'Distribution' | 'Transfer' | 'Adjustment' | 'Return' | 'Reversal' | 'KitchenIssue' | 'KitchenReturn'
  | 'LendingOut' | 'LendingReturn' | 'Retirement'; // LR (D6), appended on the API

export interface StockMovementRow {
  readonly id: string;
  readonly productId: string;
  readonly warehouseId: string;
  readonly batchId: string;
  readonly quantity: number;
  readonly transactionType: StockTransactionType;
  readonly transactionDate: string;
  readonly sourceDocumentType: string;
  readonly sourceDocumentId: string;
  readonly employeeId: string;
  /** UOM: the row's unit (from its batch). */
  readonly unitOfMeasureId?: string | null;
}

export interface StockMovementListPage {
  readonly items: readonly StockMovementRow[];
  readonly totalCount: number;
}
