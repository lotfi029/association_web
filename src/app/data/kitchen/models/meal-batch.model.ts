/**
 * M7. Wire shapes for `/api/meal-batches`, read verbatim from
 * `Kitchen.Contracts/Meals/MealBatchContracts.cs` and
 * `Kitchen.Infrastructure/Endpoints/MealBatchEndpoints.cs`. KFIX-1/F2 — read-only, exposes K7's own
 * `MealBatch` ("meals on hand") for the first time; no CRUD of its own. Gated on the existing
 * `Kitchen.Stock.View` permission (no new permission constant).
 */
export interface MealBatchSummary {
  readonly id: string;
  readonly kitchenId: string;
  readonly mealId: string;
  readonly productionOrderId: string;
  readonly producedAtUtc: string;
  readonly useByUtc: string;
  readonly producedQty: number;
  readonly remainingQty: number;
  readonly unitCost: number | null;
  readonly isPartiallyValued: boolean;
  readonly isExpired: boolean;
  /** KS-A2 (`MealBatchSummary`'s optional tail): the meal's sponsor when the batch was produced. */
  readonly sponsorSupplierId?: string | null;
  readonly sponsorNameAr?: string | null;
}

export interface MealBatchPage {
  readonly items: readonly MealBatchSummary[];
  readonly totalCount: number;
}
