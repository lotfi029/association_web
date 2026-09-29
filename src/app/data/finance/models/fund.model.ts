/**
 * W8 (Finance 1). `/api/finance/funds` — read verbatim from
 * `Finance.Contracts/Funds/FundContracts.cs` and `Finance.Infrastructure/Endpoints/FundAccountCategoryEndpoints.cs`.
 * `kind` travels as its name; money is a number with at most 2 decimals. The list is not paged (a handful of funds) and is
 * fund-scoped: a fund outside the caller's `FundAccess` (without `Finance.Funds.AllFunds`) is 404, never 403.
 */
export type FundKind = 'General' | 'Kitchen' | 'Other';

/** `FundSummary` — the balance is the sum of the fund's accounts (D-FIN-9), split into cash and bank. */
export interface FundSummary {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly nameEn: string | null;
  readonly kind: FundKind;
  readonly isSystem: boolean;
  readonly isActive: boolean;
  readonly notes: string | null;
  readonly balance: number;
  readonly cashBalance: number;
  readonly bankBalance: number;
  readonly accountCount: number;
}

/** `FundAccessItem` — one employee on the fund's access list (`GET /funds/{id}/access`, `Finance.Funds.AssignAccess`). */
export interface FundAccessItem {
  readonly employeeId: string;
  readonly employeeNumber: string;
  readonly fullNameAr: string;
  readonly isActive: boolean;
  readonly grantedBy: string;
  readonly grantedAtUtc: string;
}

/** `CreateFundCommand` (the body of `POST /funds`). The screen never shows an English name — it sends `nameEn: null`. */
export interface CreateFundCommand {
  readonly code: string;
  readonly nameAr: string;
  readonly nameEn: string | null;
  readonly notes: string | null;
}

/** The endpoint's `FundRequest` (`PUT /funds/{id}`) — `nameEn` is resent as loaded (never edited on screen). */
export interface UpdateFundRequest {
  readonly nameAr: string;
  readonly nameEn: string | null;
  readonly notes: string | null;
}
