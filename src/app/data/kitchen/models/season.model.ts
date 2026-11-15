/**
 * W6 (SE-W W1/W2). `/api/kitchen/seasons` — read verbatim from `Kitchen.Contracts/Seasons/SeasonContracts.cs` (SE-A1,
 * FIX-1/FIX-2/FIX-4). Status and role travel as names. A kitchen whose season was closed becomes inactive
 * (`kitchenIsActive`); its writes then answer 409 `Kitchen.Inactive`, and with no Active season 409 `Season.NoActiveSeason`.
 */
export type SeasonStatus = 'Planned' | 'Active' | 'Closed' | 'Cancelled';
export type SeasonSponsorRole = 'Main' | 'Meals' | 'InKind' | 'Cash' | 'Other';

export interface SeasonSummary {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly kitchenId: string;
  readonly kitchenNameAr: string | null;
  readonly startDate: string;
  readonly endDate: string;
  readonly status: SeasonStatus;
  readonly closedAtUtc: string | null;
}

export interface SeasonDetail extends SeasonSummary {
  readonly closedByEmployeeId: string | null;
  readonly closeNotes: string | null;
  readonly kitchenIsActive: boolean;
  /** KV2 (SE-4/5): the season it carried its store over to when closed. */
  readonly description: string | null;
  readonly carryOverToSeasonId: string | null;
  /** KV2 (SE-6): only a season that produced nothing can be cancelled. */
  readonly cancelReason: string | null;
}

export interface CreateSeasonCommand {
  readonly kitchenId: string;
  readonly nameAr: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly description?: string | null;
}

export interface UpdateSeasonRequest {
  readonly nameAr: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly description?: string | null;
}

/**
 * One close blocker. `kind`: OpenProductionOrder | ApprovedPlan | OpenMaterialRequest | PendingDelivery | DraftWriteOff |
 * DraftMaterialReturn | DraftMealDistribution | OpenPurchaseOrder | PendingReturnReceipt | KitchenStock | KitchenStoreStock |
 * MealBatchRemaining (`Kitchen.Application/Features/Seasons/SeasonCloseCheckBuilder.cs`); `action` names the way out.
 */
export interface SeasonCloseBlocker {
  readonly kind: string;
  readonly action: string;
  readonly documentId: string | null;
  readonly number: string | null;
  readonly status: string | null;
  readonly productId: string | null;
  readonly productNameAr: string | null;
  readonly warehouseId: string | null;
  readonly quantity: number | null;
}

export interface SeasonCloseCheck {
  readonly seasonId: string;
  readonly canClose: boolean;
  readonly blockers: readonly SeasonCloseBlocker[];
}

export interface SeasonSponsorItem {
  readonly id: string;
  readonly seasonId: string;
  readonly supplierId: string;
  readonly supplierNameAr: string | null;
  readonly role: SeasonSponsorRole;
  readonly contributionAr: string | null;
  readonly pledgedAmount: number | null;
  readonly notes: string | null;
  readonly isActive: boolean;
}

export interface AddSeasonSponsorRequest {
  readonly supplierId: string;
  readonly role: SeasonSponsorRole;
  readonly contributionAr?: string | null;
  readonly pledgedAmount?: number | null;
  readonly notes?: string | null;
}

export interface UpdateSeasonSponsorRequest {
  readonly contributionAr?: string | null;
  readonly pledgedAmount?: number | null;
  readonly notes?: string | null;
}
