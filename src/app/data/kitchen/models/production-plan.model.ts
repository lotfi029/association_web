/**
 * M7. Wire shapes for `/api/production-plans`, read verbatim from
 * `Kitchen.Contracts/Planning/ProductionPlanContracts.cs` and
 * `Kitchen.Infrastructure/Endpoints/ProductionPlanEndpoints.cs`. K9 — Draft, then Approve, then a
 * manual Close. Line management (`Update`) is a genuine third permission shape here — unlike N8's
 * asymmetry elsewhere in this module, Plans has a real, separate Update permission. Shortage-request
 * generation and order generation are both Approved-only, gated on `.Approve` (no separate
 * permission for either).
 */
export type ProductionPlanStatus = 'Draft' | 'Approved' | 'Closed';

export interface ProductionPlanSummary {
  readonly id: string;
  readonly number: string;
  readonly kitchenId: string;
  readonly planDate: string;
  readonly status: ProductionPlanStatus;
}

export interface ProductionPlanLineDetail {
  readonly id: string;
  readonly mealId: string;
  readonly plannedServings: number;
  /** KW-A (K8): the line's live (non-Cancelled) production order — null while it has none. */
  readonly orderId: string | null;
  readonly orderNumber: string | null;
  readonly orderStatus: string | null;
}

export interface ProductionPlanDetail extends ProductionPlanSummary {
  readonly lines: readonly ProductionPlanLineDetail[];
  /** FIX-1 (A5/D1): Approved, at least one order, and no open order. The close button shows only then. */
  readonly canClose: boolean;
}

/** KW-A (K4/K6) + KS-A2 (P13) `ReleasePlanResult`: the orders released (or re-requested), the material request they wait
 * on (null when none was needed), and the purchase order when something was missing even from the kitchen's store. */
export interface ReleasePlanResult {
  readonly orderIds: readonly string[];
  readonly materialRequestId: string | null;
  readonly materialRequestNumber: string | null;
  readonly purchaseOrderId: string | null;
}

/** FIX-1 (A5) `ClosePlanResult`: `PUT /close` now answers 200 — the Draft/Submitted requests it cancelled and the open
 * purchase orders it only lists (another module's). */
export interface ClosePlanResult {
  readonly cancelledRequestIds: readonly string[];
  readonly openPurchaseOrderIds: readonly string[];
}

/** D-KIT-14's own ceil rule, summed across every plan line sharing this ingredient product.
 * `availableQty` excludes a `KitchenStock` lot already expired as of the plan's own `planDate`. */
export interface ProductionPlanRequirementItem {
  readonly productId: string;
  readonly requiredQty: number;
  readonly availableQty: number;
  readonly shortfallQty: number;
}

export interface CreateProductionPlanCommand {
  readonly kitchenId: string;
  readonly planDate: string;
}

export interface AddProductionPlanLineRequest {
  readonly mealId: string;
  readonly plannedServings: number;
}
