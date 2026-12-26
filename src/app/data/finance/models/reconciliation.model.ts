/**
 * W11 (Finance 4). `/api/finance/reconciliations` — read verbatim from
 * `Finance.Contracts/Reconciliations/ReconciliationContracts.cs` and
 * `Finance.Infrastructure/Endpoints/ReconciliationEndpoints.cs`. Reads `Finance.Reconciliation.View`, the preparation steps
 * (create, cash count, statement balance, cleared items, submit, return-to-draft, cancel) `…Prepare`, approve `…Approve`.
 * Enums travel as names; dates are `yyyy-MM-dd`; money has at most 2 decimals. Fund-scoped: outside the caller's funds is
 * 404 `Reconciliation.NotFound`.
 */
export type ReconciliationKind = 'CashCount' | 'BankStatement';
export type ReconciliationStatus = 'Draft' | 'PendingApproval' | 'Approved' | 'Cancelled';

/** `ReconciliationSummary` — a row of `GET /reconciliations?accountId&status&page&size`. */
export interface ReconciliationSummary {
  readonly id: string;
  readonly number: string;
  readonly accountId: string;
  readonly accountNumber: string;
  readonly accountNameAr: string;
  readonly fundId: string;
  readonly kind: ReconciliationKind;
  readonly asOfDate: string;
  readonly status: ReconciliationStatus;
  /** The submit snapshot (null while Draft). */
  readonly systemBalance: number | null;
  readonly countedBalance: number | null;
  readonly statementBalance: number | null;
  readonly difference: number | null;
  readonly adjustmentTransactionId: string | null;
  readonly createdAtUtc: string;
  /** Who prepared it. */
  readonly createdBy?: string | null;
}

export interface ReconciliationPage {
  readonly items: readonly ReconciliationSummary[];
  readonly totalCount: number;
  readonly page: number;
  readonly pageSize: number;
}

export interface CashCountLineItem {
  readonly denomination: number;
  readonly count: number;
  readonly total: number;
}

/** `ReconciliationCandidate` — a bank-ledger row of the account dated on or before the as-of date; `cleared` = cleared by
 * THIS reconciliation (a row cleared by an earlier approved one is not a candidate). */
export interface ReconciliationCandidate {
  readonly ledgerEntryId: string;
  readonly date: string;
  readonly amount: number;
  readonly entryType: string;
  readonly transactionId: string | null;
  readonly transactionNumber: string | null;
  readonly cleared: boolean;
  /** The movement's document is of a fund the caller may not see: no id and no number. An older API does not send it. */
  readonly otherFund?: boolean;
}

/** `ReconciliationDetail` — the `Preview*` figures are computed now (a Draft's live numbers); the stored
 * `systemBalance` / `outstanding*` / `difference` are the submit snapshot (O7). */
export interface ReconciliationDetail {
  readonly id: string;
  readonly number: string;
  readonly accountId: string;
  readonly accountNumber: string;
  readonly accountNameAr: string;
  readonly accountType: string;
  readonly fundId: string;
  readonly kind: ReconciliationKind;
  readonly asOfDate: string;
  readonly status: ReconciliationStatus;
  readonly systemBalance: number | null;
  readonly countedBalance: number | null;
  readonly statementBalance: number | null;
  readonly outstandingIn: number;
  readonly outstandingOut: number;
  readonly difference: number | null;
  readonly reason: string | null;
  readonly notes: string | null;
  readonly adjustmentTransactionId: string | null;
  readonly adjustmentNumber: string | null;
  readonly preparedBy: string;
  readonly submittedBy: string | null;
  readonly submittedAtUtc: string | null;
  readonly approvedBy: string | null;
  readonly approvedAtUtc: string | null;
  readonly cancelledBy: string | null;
  readonly cancelledAtUtc: string | null;
  readonly cancelReason: string | null;
  readonly cashCount: readonly CashCountLineItem[];
  readonly clearedLedgerEntryIds: readonly string[];
  readonly previewSystemBalance: number;
  readonly previewOutstandingIn: number;
  readonly previewOutstandingOut: number;
  readonly previewDifference: number | null;
}

/** `CreateReconciliationCommand` (`POST /reconciliations`, 201 `{ id }`). */
export interface CreateReconciliationCommand {
  readonly accountId: string;
  readonly kind: ReconciliationKind;
  readonly asOfDate: string;
  readonly notes: string | null;
}

export interface CashCountLineInput {
  readonly denomination: number;
  readonly count: number;
}

/** `ReconciliationApproved` — the submit reply (NOAPP); `adjustmentNumber` is the posted `ADJ_…` when the difference was not 0. */
export interface ReconciliationApproved {
  readonly id: string;
  readonly difference: number;
  readonly adjustmentTransactionId: string | null;
  readonly adjustmentNumber: string | null;
}

/** The server default of `Finance.CashDenominations` (`SetCashCountHandler`), used when the caller can't read settings. */
export const DEFAULT_CASH_DENOMINATIONS: readonly number[] = [200, 100, 50, 20, 10, 5, 1, 0.5, 0.25];
