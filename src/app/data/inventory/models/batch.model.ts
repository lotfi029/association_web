/**
 * M4. `GET /api/inventory/batches` — read verbatim from `Inventory.Contracts/Stock/StockContracts.cs`
 * and `Inventory.Infrastructure/Endpoints/StockEndpoints.cs`. Scoped through the `StockTransactions`
 * ledger, not current `Stock` rows — a batch that once moved through a warehouse but has since been
 * fully depleted there still appears (INV-FIX-5/H6).
 */
export interface BatchListRow {
  readonly batchId: string;
  readonly productId: string;
  readonly batchNumber: string;
  readonly expiryDate: string | null;
  readonly supplierId: string | null;
  readonly unitValue: number | null;
  /** UOM: the row's unit (from its batch). */
  readonly unitOfMeasureId?: string | null;
}

export interface BatchListPage {
  readonly items: readonly BatchListRow[];
  readonly totalCount: number;
}
