/**
 * W8 (Finance 1). `/api/finance/categories` — read verbatim from `Finance.Contracts/Categories/CategoryContracts.cs` and
 * `Finance.Infrastructure/Endpoints/FundAccountCategoryEndpoints.cs`. `direction` is `Income` or `Expense` (fixed at
 * create); `appliesTo` is `AnyFund`, `General` or `Kitchen`. The list takes `direction`, `appliesTo`, `includeInactive`.
 */
export type CategoryDirection = 'Income' | 'Expense';
export type CategoryAppliesTo = 'AnyFund' | 'General' | 'Kitchen';

/** `CategorySummary`. */
export interface FinanceCategorySummary {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly nameEn: string | null;
  readonly direction: CategoryDirection;
  readonly appliesTo: CategoryAppliesTo;
  readonly parentId: string | null;
  readonly isSystem: boolean;
  readonly isActive: boolean;
}

/** `CreateCategoryCommand` (`POST /categories`). The screen never shows an English name — it sends `nameEn: null`. */
export interface CreateFinanceCategoryCommand {
  readonly code: string;
  readonly nameAr: string;
  readonly nameEn: string | null;
  readonly direction: CategoryDirection;
  readonly appliesTo: CategoryAppliesTo;
  readonly parentId: string | null;
}

/** The endpoint's `CategoryRequest` (`PUT /categories/{id}`) — `nameEn` is resent as loaded. */
export interface UpdateFinanceCategoryRequest {
  readonly nameAr: string;
  readonly nameEn: string | null;
  readonly appliesTo: CategoryAppliesTo;
  readonly parentId: string | null;
}
