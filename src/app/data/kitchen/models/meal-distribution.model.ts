/**
 * M7. Wire shapes for `/api/meal-distributions`, read verbatim from
 * `Kitchen.Contracts/Distributions/MealDistributionContracts.cs` and
 * `Kitchen.Infrastructure/Endpoints/MealDistributionEndpoints.cs`. K8 — both modes (Beneficiaries,
 * Bulk). Draft, then Confirm or Cancel — **Draft-only cancel** (D-KIT-19), matching this module's
 * own consistent convention. No separate `.Update` permission — line management is gated on
 * `.Create`.
 *
 * **API gap, not built around:** `MealDistributionDetail` carries no allocation data, and no
 * endpoint anywhere exposes `MealDistributionAllocation`/`MealTransaction` rows — confirmed by
 * reading `GetMealDistributions.cs` and grepping the whole Kitchen module for any read side of
 * either table. The plan's own "FEFO allocation table after confirm" cannot be built from a real
 * response; recorded under Blocked in PROGRESS.md rather than faked from `MealBatchAllocator`'s
 * documented behaviour.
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

/** `beneficiaryId` is required in Beneficiaries mode and forbidden in Bulk mode. */
export interface AddMealDistributionLineRequest {
  readonly mealId: string;
  readonly qty: number;
  readonly beneficiaryId?: string | null;
}
