/**
 * M7. Wire shapes for `/api/production-orders`, read verbatim from
 * `Kitchen.Contracts/Production/ProductionOrderContracts.cs` and
 * `Kitchen.Infrastructure/Endpoints/ProductionOrderEndpoints.cs`. K7 — Draft (lines auto-generated
 * from the meal's own active recipe, D-KIT-14's ceil rule), then Produce or Cancel (Cancelled is
 * reachable only from Draft — once Produced, never cancelled or reversed). No create-time date
 * (R3) — the server sets `productionDate` only at Produce, from the organization calendar.
 */
export type ProductionOrderStatus = 'Draft' | 'Produced' | 'Cancelled';

export interface ProductionOrderSummary {
  readonly id: string;
  readonly number: string;
  readonly kitchenId: string;
  readonly mealId: string;
  readonly servings: number;
  readonly productionDate: string | null;
  readonly status: ProductionOrderStatus;
}

export interface ProductionOrderLineDetail {
  readonly id: string;
  readonly productId: string;
  readonly plannedQty: number;
  readonly actualQty: number;
}

/** `mealBatchId` is null until Produced — at most one batch per order. */
export interface ProductionOrderDetail extends ProductionOrderSummary {
  readonly planLineId: string | null;
  readonly totalCost: number;
  readonly valuedQty: number;
  readonly unvaluedQty: number;
  readonly lines: readonly ProductionOrderLineDetail[];
  readonly mealBatchId: string | null;
}

export interface CreateProductionOrderCommand {
  readonly kitchenId: string;
  readonly mealId: string;
  readonly servings: number;
}
