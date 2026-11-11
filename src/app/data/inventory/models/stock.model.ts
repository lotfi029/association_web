/**
 * M5. `GET /api/inventory/stock` — read verbatim from `Inventory.Contracts/Stock/StockContracts.cs`
 * and `Inventory.Infrastructure/Endpoints/StockEndpoints.cs`. N2's own minimal slice — current stock
 * per `(ProductId, WarehouseId, BatchId)`, paged, no zero-quantity rows (unlike the Reports module's
 * `GetCurrentStockReportQuery`, which has an `IncludeZero` flag this simpler endpoint lacks).
 */
export interface StockLevelItem {
  readonly productId: string;
  readonly warehouseId: string;
  readonly batchId: string;
  readonly quantity: number;
  readonly supplierId: string | null;
  readonly unitValue: number | null;
  /** UOM: the row's unit (from its batch). */
  readonly unitOfMeasureId?: string | null;
}

export interface StockListPage {
  readonly items: readonly StockLevelItem[];
  readonly totalCount: number;
}
