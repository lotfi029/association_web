/**
 * W5 (KS-W2 W7). `GET /api/kitchen/meals/{id}/availability?kitchenId&servings&date` and
 * `POST /api/kitchen/production-requests` — read verbatim from `Kitchen.Contracts/Meals/MealAvailabilityContracts.cs`
 * and `Kitchen.Contracts/Production/ProductionRequestContracts.cs` (KS-A2 P6/P12, SE-A2).
 *
 * `toRequest` = max(0, required − max(0, in kitchen − reservedByReady) − in transit); `missing` = max(0, toRequest −
 * in the kitchen's store); `inMainInventory` is information only (D6: a transfer could avoid a purchase).
 */
export type MealAvailabilityStatus = 'Ready' | 'RequestNeeded' | 'PurchaseNeeded';

export interface IngredientAvailability {
  readonly productId: string;
  readonly productNameAr: string;
  readonly unitSymbolAr: string | null;
  readonly required: number;
  readonly inKitchen: number;
  readonly inTransit: number;
  readonly toRequest: number;
  readonly inKitchenStore: number;
  readonly missing: number;
  readonly inMainInventory: number;
  readonly reservedByReady?: number;
}

export interface MealAvailability {
  readonly mealId: string;
  readonly kitchenId: string;
  readonly servings: number;
  readonly date: string;
  readonly status: MealAvailabilityStatus;
  readonly kitchenHasStore: boolean;
  readonly storeWarehouseId: string | null;
  readonly storeNameAr: string | null;
  readonly lines: readonly IngredientAvailability[];
}

export interface CreateProductionRequestCommand {
  readonly kitchenId: string;
  readonly mealId: string;
  readonly servings: number;
  readonly productionDate: string;
  readonly sponsorSupplierId?: string | null;
  readonly storeWarehouseId?: string | null;
  readonly notes?: string | null;
}

/** `purchaseOrderNumber` is null here: Inventory creates the PO from the outbox after the commit (the order carries it later). */
export interface ProductionRequestResult {
  readonly planId: string;
  readonly planNumber: string;
  readonly productionOrderId: string;
  readonly productionOrderNumber: string;
  readonly status: string;
  readonly materialRequestId: string | null;
  readonly materialRequestNumber: string | null;
  readonly purchaseOrderId: string | null;
  readonly purchaseOrderNumber: string | null;
  readonly lines: readonly IngredientAvailability[];
}
