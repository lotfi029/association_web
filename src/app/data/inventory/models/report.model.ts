/**
 * M8. Wire shapes for `/api/inventory/reports/*`, read verbatim from
 * `Inventory.Contracts/Reports/ReportContracts.cs` and
 * `Inventory.Infrastructure/Endpoints/ReportEndpoints.cs`. FR-RPT-001..013 — thirteen reports, every
 * one gated by `Inventory.Reports.View`; `export=true` additionally needs `Inventory.Reports.Export`
 * (INV-FIX-5/H6 — checked server-side, not just a frontend gate) and raises the page-size cap from
 * 200 to 5000.
 */
export interface ReportPage<TRow> {
  readonly items: readonly TRow[];
  readonly totalCount: number;
}

export interface CurrentStockRow {
  readonly productId: string;
  readonly warehouseId: string;
  readonly batchId: string;
  readonly batchNumber: string;
  readonly expiryDate: string | null;
  readonly quantity: number;
  readonly supplierId: string | null;
  readonly unitValue: number | null;
  /** UOM: the row's unit (from its batch). */
  readonly unitOfMeasureId?: string | null;
}

export interface StockMovementRow {
  readonly id: string;
  readonly productId: string;
  readonly warehouseId: string;
  readonly batchId: string;
  readonly quantity: number;
  readonly transactionType: string;
  readonly transactionDate: string;
  readonly sourceDocumentType: string;
  readonly sourceDocumentId: string;
  readonly employeeId: string;
  /** UOM: the row's unit (from its batch). */
  readonly unitOfMeasureId?: string | null;
}

export interface LowStockRow {
  readonly productId: string;
  readonly warehouseId: string;
  readonly currentQuantity: number;
  readonly minimumQuantity: number;
}

export interface ExpiringStockRow {
  readonly batchId: string;
  readonly productId: string;
  readonly warehouseId: string;
  readonly batchNumber: string;
  readonly expiryDate: string;
  readonly quantity: number;
  /** UOM: the row's unit (from its batch). */
  readonly unitOfMeasureId?: string | null;
}

export interface SupplierHistoryRow {
  readonly receiptId: string;
  readonly receiptNumber: string;
  readonly supplierId: string;
  readonly warehouseId: string;
  readonly receiptDate: string;
  readonly productId: string;
  readonly quantity: number;
  readonly unitValue: number | null;
  /** UOM: the row's unit (from its batch). */
  readonly unitOfMeasureId?: string | null;
}

export interface DistributionReportRow {
  readonly distributionId: string;
  readonly distributionNumber: string;
  readonly warehouseId: string;
  readonly familyId: string;
  readonly distributionDate: string;
  readonly productId: string;
  readonly quantity: number;
  /** UOM: the row's unit. */
  readonly unitOfMeasureId?: string | null;
}

export interface BeneficiaryAssistanceRow {
  readonly distributionId: string;
  readonly distributionNumber: string;
  readonly distributionDate: string;
  readonly warehouseId: string;
  readonly productId: string;
  readonly quantity: number;
  /** UOM: the row's unit. */
  readonly unitOfMeasureId?: string | null;
}

export interface AidValueRow {
  readonly categoryId: string;
  readonly valuedQuantity: number;
  readonly totalValue: number;
  readonly unvaluedQuantity: number;
}

export interface AdjustmentReportRow {
  readonly adjustmentId: string;
  readonly adjustmentNumber: string;
  readonly warehouseId: string;
  readonly adjustmentDate: string;
  readonly reason: string;
  readonly status: string;
  readonly totalDifference: number;
  readonly lineCount: number;
}

export interface TransferReportRow {
  readonly transferId: string;
  readonly transferNumber: string;
  readonly sourceWarehouseId: string;
  readonly destinationWarehouseId: string;
  readonly status: string;
  readonly dispatchDate: string | null;
  readonly receiptDate: string | null;
}

export interface BatchTraceRow {
  readonly transactionDate: string;
  readonly transactionType: string;
  readonly warehouseId: string;
  readonly quantity: number;
  readonly sourceDocumentType: string;
  readonly sourceDocumentId: string;
  readonly employeeId: string;
}

export interface BatchTraceReport {
  readonly batchId: string;
  readonly productId: string;
  readonly batchNumber: string;
  readonly expiryDate: string | null;
  readonly transactions: readonly BatchTraceRow[];
}

export interface SupplierCatalogueRow {
  readonly supplierId: string;
  readonly productId: string;
  readonly supplierSku: string | null;
  readonly isPreferred: boolean;
  readonly lastKnownUnitValue: number | null;
}
