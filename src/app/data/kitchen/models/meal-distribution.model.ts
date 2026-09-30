/**
 * M7. Wire shapes for `/api/meal-distributions`, read verbatim from
 * `Kitchen.Contracts/Distributions/MealDistributionContracts.cs` and
 * `Kitchen.Infrastructure/Endpoints/MealDistributionEndpoints.cs`. K8 — both modes (Beneficiaries,
 * Bulk). Draft, then Confirm or Cancel — **Draft-only cancel** (D-KIT-19), matching this module's
 * own consistent convention. No separate `.Update` permission — line management is gated on
 * `.Create`.
 *
 * W1 (M9.5 G1): the FEFO allocation rows of a Confirmed distribution now come from
 * `GET /api/meal-distributions/{id}/allocations` (B1.2, `MealDistributionAllocationItem`).
 */
export type MealDistributionMode = 'Beneficiaries' | 'Bulk';

export interface MealDistributionSummary {
  readonly id: string;
  readonly number: string;
  readonly kitchenId: string;
  readonly date: string;
  readonly mode: MealDistributionMode;
  readonly status: string;
}

export interface MealDistributionLineDetail {
  readonly id: string;
  readonly mealId: string;
  readonly qty: number;
  readonly beneficiaryId: string | null;
  /** KS-A2 (P2): the sponsor(s) of the batches this line was allocated from. */
  readonly sponsorNameAr?: string | null;
}

export interface MealDistributionDetail extends MealDistributionSummary {
  readonly recipientNote: string | null;
  readonly lines: readonly MealDistributionLineDetail[];
}

/** `recipientNote` is required when `mode` is Bulk (the domain's own invariant). */
export interface CreateMealDistributionCommand {
  readonly kitchenId: string;
  readonly date: string;
  readonly mode: MealDistributionMode;
  readonly recipientNote?: string | null;
}

/** W1 (G1). `MealDistributionAllocationItem(Guid LineId, Guid MealBatchId, string? BatchNumber, int Qty)` — one row per
 * (line, meal batch) the FEFO allocator drew from on confirm. `batchNumber` is always null for meal batches (B1.2-6);
 * the batch is shown by its produced date and use-by instead (`MealBatchCache`). */
export interface MealDistributionAllocationItem {
  readonly lineId: string;
  readonly mealBatchId: string;
  readonly batchNumber: string | null;
  readonly qty: number;
}

/** `beneficiaryId` is required in Beneficiaries mode and forbidden in Bulk mode. */
export interface AddMealDistributionLineRequest {
  readonly mealId: string;
  readonly qty: number;
  readonly beneficiaryId?: string | null;
}
