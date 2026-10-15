/**
 * M7. Wire shapes for `/api/production-orders`, read verbatim from
 * `Kitchen.Contracts/Production/ProductionOrderContracts.cs` and
 * `Kitchen.Infrastructure/Endpoints/ProductionOrderEndpoints.cs`. K7 — Draft (lines auto-generated
 * from the meal's own active recipe, D-KIT-14's ceil rule), then Produce or Cancel (Cancelled is
 * reachable only from Draft — once Produced, never cancelled or reversed). No create-time date
 * (R3) — the server sets `productionDate` only at Produce, from the organization calendar.
 */
/** W3 (KW-W W1): KW-A added AwaitingMaterials 4 / Ready 5 / MaterialsRejected 6; KS-A2 AwaitingPurchase 7. */
export type ProductionOrderStatus = 'Draft' | 'Produced' | 'Cancelled' | 'AwaitingMaterials' | 'Ready' | 'MaterialsRejected' | 'AwaitingPurchase';

/** The statuses in which an order is still open (line edits, cancel). */
export const OPEN_ORDER_STATUSES: readonly ProductionOrderStatus[] = ['Draft', 'AwaitingMaterials', 'Ready', 'MaterialsRejected', 'AwaitingPurchase'];

/** SE-A2 (F2) `LinkedRequestItem`: one material request the order is linked to. `purpose` is Manual | Initial | TopUp |
 * ReRequest; `isActive` false for a link superseded by a re-request. */
export interface LinkedRequestItem {
  readonly id: string;
  readonly number: string;
  readonly purpose: string;
  readonly status: string;
  readonly isActive: boolean;
}

export interface ProductionOrderSummary {
  readonly id: string;
  readonly number: string;
  readonly kitchenId: string;
  readonly mealId: string;
  readonly servings: number;
  readonly productionDate: string | null;
  readonly status: ProductionOrderStatus;
  /** KW-A (K8), appended: the order's latest ACTIVE linked material request (SE-A2). */
  readonly materialRequestId: string | null;
  readonly materialRequestNumber: string | null;
  /** KS-A2, appended: the sponsor and the purchase order the order waits on (W5 builds on these). */
  readonly sponsorSupplierId: string | null;
  readonly sponsorNameAr: string | null;
  readonly purchaseOrderId: string | null;
  readonly purchaseOrderNumber: string | null;
}

export interface ProductionOrderLineDetail {
  readonly id: string;
  readonly productId: string;
  readonly plannedQty: number;
  readonly actualQty: number;
  /** KXW-0 (FR-017.9): an approved extra's line (absent on older API builds = false). */
  readonly isExtra?: boolean;
  readonly extraId?: string | null;
  /** «مصروف عام» — an overhead extra, outside the batch money. */
  readonly chargeToOverhead?: boolean;
}

/** `mealBatchId` is null until Produced — at most one batch per order. */
export interface ProductionOrderDetail extends ProductionOrderSummary {
  readonly planLineId: string | null;
  /** Null without `Kitchen.Costing.View` (FIX-4): hide it, never «0». */
  readonly totalCost: number | null;
  readonly valuedQty: number;
  readonly unvaluedQty: number;
  readonly lines: readonly ProductionOrderLineDetail[];
  readonly mealBatchId: string | null;
  /** SE-A2 (F2): every material request the order is linked to (Initial / TopUp / ReRequest…). */
  readonly requests: readonly LinkedRequestItem[] | null;
}

export interface CreateProductionOrderCommand {
  readonly kitchenId: string;
  readonly mealId: string;
  readonly servings: number;
  /** KS-A2 (P2): defaults to the meal's sponsor server-side when omitted. */
  readonly sponsorSupplierId?: string | null;
}
