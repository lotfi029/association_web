/**
 * W8 (Finance 1). `/api/finance/accounts` — read verbatim from `Finance.Contracts/Accounts/AccountContracts.cs` and
 * `Finance.Infrastructure/Endpoints/FundAccountCategoryEndpoints.cs`. `type` is `Cash` or `Bank`; `openingDate` is a
 * `DateOnly` string (`yyyy-MM-dd`); money has at most 2 decimals. An account serves every fund: anyone who
 * reads accounts reads its full balance.
 */
export type AccountType = 'Cash' | 'Bank';

/** `AccountSummary` — a row of `GET /accounts?fundId&type&activeOnly` (not paged). An account carries money of any fund; `fundId`
 * keeps the ones that fund has movements on. */
export interface AccountSummary {
  readonly id: string;
  readonly number: string;
  readonly nameAr: string;
  readonly type: AccountType;
  readonly bankName: string | null;
  readonly accountNumber: string | null;
  readonly balance: number;
  readonly isActive: boolean;
  /** FRD-A3: the last approved reconciliation's date; null = never reconciled. */
  readonly lastReconciledOn?: string | null;
  /** FRD-A3: what the waiting documents (Draft / PendingApproval) would add and take when posted. */
  readonly pendingIn?: number | null;
  readonly pendingOut?: number | null;
  /** «الخزينة الرئيسية»: the cash box collections start on; one for the association. */
  readonly isMain?: boolean;
  /** The setting: how many days an account may go without a check. */
  readonly checkAfterDays?: number;
}

/** One fund's money on an account; `fundId` null: the funds outside the caller's scope, together. */
export interface AccountFundPart {
  readonly fundId: string | null;
  readonly nameAr: string;
  readonly amount: number;
}

/** `AccountDetail` — `fundId`: whose the starting balance was, null outside the caller's funds. `funds`: whose money is on it now. */
export interface AccountDetail {
  readonly id: string;
  readonly number: string;
  readonly nameAr: string;
  readonly type: AccountType;
  readonly fundId: string | null;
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
  readonly isMain?: boolean;
  readonly funds?: readonly AccountFundPart[] | null;
}

/** `CreateAccountCommand` (`POST /accounts`). `fundId`: whose money the starting balance is; needed only with one. */
export interface CreateAccountCommand {
  readonly nameAr: string;
  readonly type: AccountType;
  readonly fundId: string | null;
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
 * (create only) — it resends the loaded values, which the server treats as "unchanged"; a null `fundId` keeps the fund. */
export interface UpdateAccountRequest {
  readonly nameAr: string;
  readonly fundId: string | null;
  readonly bankName: string | null;
  readonly bankBranch: string | null;
  readonly accountNumber: string | null;
  readonly iban: string | null;
  readonly custodianEmployeeId: string | null;
  readonly openingBalance: number;
  readonly openingDate: string;
  readonly notes: string | null;
}
