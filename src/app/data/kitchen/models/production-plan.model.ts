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
}

export interface ProductionPlanDetail extends ProductionPlanSummary {
  readonly lines: readonly ProductionPlanLineDetail[];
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
