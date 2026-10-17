/**
 * W8 (Finance 1). `/api/finance/categories` — read verbatim from `Finance.Contracts/Categories/CategoryContracts.cs` and
 * `Finance.Infrastructure/Endpoints/FundAccountCategoryEndpoints.cs`. `direction` is `Income` or `Expense` (fixed at
 * create); `appliesTo` is `AnyFund`, `General` or `Kitchen`. The list takes `direction`, `appliesTo`, `includeInactive`.
 */
export type CategoryDirection = 'Income' | 'Expense';
export type CategoryAppliesTo = 'AnyFund' | 'General' | 'Kitchen' | 'Loan';

/** `CategorySummary`. */
export interface FinanceCategorySummary {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly direction: CategoryDirection;
  readonly appliesTo: CategoryAppliesTo;
  readonly parentId: string | null;
  readonly isSystem: boolean;
  readonly isActive: boolean;
  /** Rev. 2 (`CategorySummary.Kind`): Normal, LoanPayout, LoanRepayment, AssetPurchase, Payroll or Settlement. */
  readonly kind: string;
}

/** `CreateCategoryCommand` (`POST /categories`). Arabic name only (BS-A1b: no English name). */
export interface CreateFinanceCategoryCommand {
  readonly code: string;
  readonly nameAr: string;
  readonly direction: CategoryDirection;
  readonly appliesTo: CategoryAppliesTo;
  readonly parentId: string | null;
}

/** The endpoint's `CategoryRequest` (`PUT /categories/{id}`) — Arabic name only (BS-A1b). */
export interface UpdateFinanceCategoryRequest {
  readonly nameAr: string;
  readonly appliesTo: CategoryAppliesTo;
  readonly parentId: string | null;
}
