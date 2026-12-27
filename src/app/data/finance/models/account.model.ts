/**
 * W8 (Finance 1). `/api/finance/accounts` — read verbatim from `Finance.Contracts/Accounts/AccountContracts.cs` and
 * `Finance.Infrastructure/Endpoints/FundAccountCategoryEndpoints.cs`. `type` is `Cash` or `Bank`; `openingDate` is a
 * `DateOnly` string (`yyyy-MM-dd`); money has at most 2 decimals. Fund-scoped: an account of a fund outside the caller's
 * scope is 404 `Finance.AccountNotFound`.
 */
export type AccountType = 'Cash' | 'Bank';

/** `AccountSummary` — a row of `GET /accounts?fundId&type&activeOnly` (not paged). */
export interface AccountSummary {
  readonly id: string;
  readonly number: string;
  readonly nameAr: string;
  readonly type: AccountType;
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly bankName: string | null;
  readonly accountNumber: string | null;
  readonly balance: number;
  readonly isActive: boolean;
  /** FRD-A3: the last approved reconciliation's date; null = never reconciled. */
  readonly lastReconciledOn?: string | null;
  /** FRD-A3: what the waiting documents (Draft / PendingApproval) would add and take when posted. */
  readonly pendingIn?: number | null;
  readonly pendingOut?: number | null;
  /** «الخزينة الرئيسية»: the cash box its fund's collections start on; at most one per fund. */
  readonly isMain?: boolean;
}

/** `AccountDetail` — `hasMovements`: a ledger row other than an Opening one exists (the fund and opening are locked). */
export interface AccountDetail {
  readonly id: string;
  readonly number: string;
  readonly nameAr: string;
  readonly type: AccountType;
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly bankName: string | null;
  readonly bankBranch: string | null;
  readonly accountNumber: string | null;
  readonly iban: string | null;
  readonly custodianEmployeeId: string | null;
  readonly custodianNameAr: string | null;
  readonly openingBalance: number;
  readonly openingDate: string;
  readonly balance: number;
  readonly notes: string | null;
  readonly isActive: boolean;
  readonly hasMovements: boolean;
  readonly createdAtUtc: string;
  readonly lastReconciledOn?: string | null;
  readonly pendingIn?: number | null;
  readonly pendingOut?: number | null;
  /** «الخزينة الرئيسية»: the cash box its fund's collections start on; at most one per fund. */
  readonly isMain?: boolean;
}

/** `CreateAccountCommand` (`POST /accounts`). */
export interface CreateAccountCommand {
  readonly nameAr: string;
  readonly type: AccountType;
  readonly fundId: string;
  readonly bankName: string | null;
  readonly bankBranch: string | null;
  readonly accountNumber: string | null;
  readonly iban: string | null;
  readonly custodianEmployeeId: string | null;
  readonly openingBalance: number;
  readonly openingDate: string;
  readonly notes: string | null;
}

/** The endpoint's `AccountRequest` (`PUT /accounts/{id}`). The screen edits neither the opening balance nor its date
 * (create only) — it resends the loaded values, which the server treats as "unchanged". */
export interface UpdateAccountRequest {
  readonly nameAr: string;
  readonly fundId: string;
  readonly bankName: string | null;
  readonly bankBranch: string | null;
  readonly accountNumber: string | null;
  readonly iban: string | null;
  readonly custodianEmployeeId: string | null;
  readonly openingBalance: number;
  readonly openingDate: string;
  readonly notes: string | null;
}
