/**
 * M8. Wire shapes for `/api/kitchen-reports/*`, read verbatim from
 * `Kitchen.Contracts/Reports/ReportContracts.cs` and
 * `Kitchen.Infrastructure/Endpoints/ReportEndpoints.cs`. K10 — nine reports, every one gated by
 * `Kitchen.Reports.View`; `export=true` additionally needs `Kitchen.Reports.Export`.
 */
export interface KitchenReportPage<TRow> {
  readonly items: readonly TRow[];
  readonly totalCount: number;
}

export interface KitchenStockReportRow {
  readonly kitchenId: string;
  readonly productId: string;
  readonly sourceBatchId: string;
  readonly warehouseId: string;
  readonly quantity: number;
  readonly batchNumber: string | null;
  readonly expiryDate: string | null;
  readonly isExpired: boolean;
}

export interface ConsumptionReportRow {
  readonly kitchenId: string;
  readonly productId: string;
  readonly totalConsumed: number;
}

export interface ProductionCostReportRow {
  readonly orderId: string;
  readonly number: string;
  readonly kitchenId: string;
  readonly mealId: string;
  readonly productionDate: string | null;
  readonly servings: number;
  readonly totalCost: number;
  readonly valuedQty: number;
  readonly unvaluedQty: number;
}

export interface MealDistributionReportRow {
  readonly distributionId: string;
  readonly number: string;
  readonly kitchenId: string;
  readonly date: string;
  readonly mode: string;
  readonly mealId: string;
  readonly qty: number;
  readonly beneficiaryId: string | null;
}

export interface MaterialWasteReportRow {
  readonly writeOffId: string;
  readonly number: string;
  readonly kitchenId: string;
  readonly productId: string;
  readonly sourceBatchId: string;
  readonly quantity: number;
  readonly reason: string;
}

export interface MealWasteReportRow {
  readonly id: string;
  readonly number: string;
  readonly kitchenId: string;
  readonly mealBatchId: string;
  readonly quantity: number;
  readonly reason: string;
  readonly employeeId: string | null;
}

export interface RequestFulfilmentReportRow {
  readonly requestId: string;
  readonly number: string;
  readonly kitchenId: string;
  readonly productId: string;
  readonly requestedQty: number;
  readonly issuedQty: number;
  readonly status: string;
}

export interface PlannedVsProducedReportRow {
  readonly planId: string;
  readonly planNumber: string;
  readonly planLineId: string;
  readonly mealId: string;
  readonly plannedServings: number;
  readonly orderId: string | null;
  readonly actualServings: number | null;
  readonly producedQty: number | null;
  readonly orderStatus: string | null;
}

export interface MaterialReturnReportRow {
  readonly returnId: string;
  readonly number: string;
  readonly kitchenId: string;
  readonly productId: string;
  readonly sourceBatchId: string;
  readonly warehouseId: string;
  readonly quantity: number;
  readonly status: string;
}

/** K10/R7. Every count kitchen-scoped, no org-wide exemption. */
export interface KitchenDashboard {
  readonly pendingDeliveries: number;
  readonly mealsExpiringSoon: number;
  readonly expiredMealsNotWrittenOff: number;
  readonly openRequests: number;
  readonly expiredRawMaterialLots: number;
  readonly expiredRawMaterials: readonly ExpiredMaterialQty[];
  /** KXW-0 (FR-017): extras waiting for a decision, and approved extras whose purchase was cancelled and not yet resolved
   * by a reduce (KXF-5) — kitchen-scoped. Absent on an older API = 0 / none. */
  readonly extrasPendingApproval?: number;
  readonly extrasPurchaseCancelled?: number;
  readonly extrasNeedingAction?: readonly ExtraActionItem[] | null;
}

/** `Kitchen.Contracts/Reports/ReportContracts.cs` `ExtraActionItem` (top 20, oldest first). */
export interface ExtraActionItem {
  readonly id: string;
  readonly number: string;
  readonly productionOrderId: string;
  readonly productionOrderNumber: string;
  readonly sourceStatus: string;
}

export interface ExpiredMaterialQty {
  readonly productId: string;
  readonly quantity: number;
}
