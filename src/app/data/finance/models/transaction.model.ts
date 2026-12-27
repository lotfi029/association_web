import type { PartyType, TransactionParty, TransactionPartyLine } from './party-account.model';

/**
 * W9 (Finance 2). `/api/finance/transactions`, `/incomes`, `/expenses`, `/transfers`, `/approvals` — read verbatim from
 * `Finance.Contracts/Transactions/TransactionContracts.cs` and `Finance.Infrastructure/Endpoints/TransactionEndpoints.cs`.
 * Enums travel as names; `date` is a `DateOnly` string (`yyyy-MM-dd`); timestamps are UTC ISO strings; money has at most
 * 2 decimals. Fund-scoped: a document outside the caller's funds is 404 `Finance.TransactionNotFound`.
 */
export type TransactionType = 'Income' | 'Expense' | 'Transfer' | 'Adjustment' | 'Reversal' | 'FundTransfer';
export type TransactionStatus = 'Draft' | 'PendingApproval' | 'Approved' | 'Rejected' | 'Cancelled';
/** «المصدر»: the module a document came from; a reversal has its original's. */
export type TransactionSource = 'Inventory' | 'Kitchen' | 'Needs' | 'Sponsorships' | 'Loans' | 'Manual';
export type PaymentMethod = 'Cash' | 'BankTransfer' | 'Cheque' | 'Card' | 'MobileWallet';

/** `TransactionSummary` — one row of the register (`GET /transactions`) and of the approvals queue (`GET /approvals`). */
export interface TransactionSummary extends TransactionLinks {
  readonly id: string;
  readonly number: string;
  readonly type: TransactionType;
  readonly status: TransactionStatus;
  readonly date: string;
  readonly amount: number;
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly toFundId: string | null;
  /** The other fund of a transfer between funds; null elsewhere and when the caller can't see it, absent from an older API. */
  readonly toFundNameAr?: string | null;
  readonly isInterFund: boolean;
  readonly accountId: string | null;
  readonly accountNameAr: string | null;
  readonly fromAccountId: string | null;
  readonly fromAccountNameAr: string | null;
  readonly toAccountId: string | null;
  readonly toAccountNameAr: string | null;
  readonly categoryId: string | null;
  readonly categoryNameAr: string | null;
  readonly isSystemGenerated: boolean;
  readonly needsReview: boolean;
  readonly reversesTransactionId: string | null;
  readonly reversedByTransactionId: string | null;
  readonly createdBy: string | null;
  readonly createdAtUtc: string;
  readonly approvedBy: string | null;
  readonly approvedAtUtc: string | null;
  readonly source: TransactionSource;
  /** PTY: the sponsor (else the family) the document is about; absent = the association's only. */
  readonly party?: TransactionParty | null;
  /** FRD-A1: who the money came from or went to - the supplier, else the family, else the free text; null on transfers. */
  readonly counterpartyNameAr?: string | null;
  /** FRD-A1: the document's statement («البيان»), the register row's title. */
  readonly notes?: string | null;
}

/** R2-FIX-1 (A-1): the document's links (null when not set) — a loan payout / collection / their reversal carries the
 * loan; a settlement (`?settles=`) the entry it settles; a payroll document its sheet. */
export interface TransactionLinks {
  readonly loanId?: string | null;
  readonly loanNumber?: string | null;
  readonly borrowerName?: string | null;
  readonly settlesEntryId?: string | null;
  readonly payrollPostingId?: string | null;
}

/** `TransactionPage` — `page` is 1-based; `size` ≤ 200. */
export interface TransactionPage {
  readonly items: readonly TransactionSummary[];
  readonly totalCount: number;
  readonly page: number;
  readonly pageSize: number;
}

/** `TransactionDetail` — every field with the names resolved server-side; `hasAttachment` downloads at
 * `GET /transactions/{id}/attachment`; `reversesNumber` / `reversedByNumber` are the reversal links. */
export interface TransactionDetail extends TransactionLinks {
  readonly id: string;
  readonly number: string;
  readonly type: TransactionType;
  readonly status: TransactionStatus;
  readonly date: string;
  readonly amount: number;
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly fundKind: string;
  readonly toFundId: string | null;
  readonly toFundNameAr: string | null;
  readonly isInterFund: boolean;
  readonly accountId: string | null;
  readonly accountNameAr: string | null;
  readonly fromAccountId: string | null;
  readonly fromAccountNameAr: string | null;
  readonly toAccountId: string | null;
  readonly toAccountNameAr: string | null;
  readonly categoryId: string | null;
  readonly categoryNameAr: string | null;
  readonly adjustmentSign: number | null;
  readonly paymentMethod: PaymentMethod | null;
  readonly sourceSupplierId: string | null;
  readonly sourceSupplierNameAr: string | null;
  readonly sourceText: string | null;
  readonly payeeSupplierId: string | null;
  readonly payeeSupplierNameAr: string | null;
  readonly payeeFamilyId: string | null;
  readonly payeeFamilyNameAr: string | null;
  readonly payeeText: string | null;
  readonly reference: string | null;
  readonly notes: string | null;
  readonly sourceReceiptId: string | null;
  readonly sourcePurchaseOrderId: string | null;
  readonly reconciliationId: string | null;
  readonly reversesTransactionId: string | null;
  readonly reversesNumber: string | null;
  readonly reversedByTransactionId: string | null;
  readonly reversedByNumber: string | null;
  readonly reversalReason: string | null;
  readonly isSystemGenerated: boolean;
  readonly needsReview: boolean;
  readonly needsReviewReason: string | null;
  /** INT: the source owning the amount and fund (`Sponsorship` / `KitchenCost`); null when Finance owns them. */
  readonly lockedBy?: 'Sponsorship' | 'KitchenCost' | null;
  /** PTY: the posted party rows, else the planned lines of a Draft. */
  readonly partyLines?: readonly TransactionPartyLine[] | null;
  /** NWF N3: the needs an expense was made for (a hidden one has no id or number). */
  readonly needs?: readonly { readonly id: string | null; readonly number: string | null; readonly hidden: boolean }[] | null;
  readonly hasAttachment: boolean;
  readonly attachmentFileName: string | null;
  readonly createdBy: string | null;
  readonly createdByNameAr: string | null;
  readonly createdAtUtc: string;
  readonly submittedBy: string | null;
  readonly submittedAtUtc: string | null;
  readonly approvedBy: string | null;
  readonly approvedByNameAr: string | null;
  readonly approvedAtUtc: string | null;
  readonly rejectedBy: string | null;
  readonly rejectedAtUtc: string | null;
  readonly rejectReason: string | null;
  readonly cancelledBy: string | null;
  readonly cancelledAtUtc: string | null;
  readonly cancelReason: string | null;
  readonly source: TransactionSource;
  /** The transfer that took this document's missing part from the general fund, or the payment such a transfer completes; with
   * them the reversals of both. `isWhole`: this document is the part, that one the whole. */
  readonly linked?: readonly LinkedDocument[] | null;
  /** Who confirmed that the posting takes a fund below zero. */
  readonly belowZeroConfirmedBy?: string | null;
  readonly belowZeroConfirmedByNameAr?: string | null;
  /** Why a posted document can't be reversed now (`message` is the server's Arabic sentence); null when it can, or when it
   * is not posted. Absent on an API from before the one-step reversal. */
  readonly reverseBlocked?: { readonly code: string; readonly message: string } | null;
}

export interface LinkedDocument {
  readonly id: string;
  readonly number: string;
  readonly type: TransactionType;
  readonly amount: number;
  readonly fundNameAr: string | null;
  readonly isWhole: boolean;
}

/** `GET /transactions` filters — all optional; `type`/`status`/`source` by name; `from`/`to` bound the document date, inclusive. */
export interface TransactionFilters {
  readonly type?: string | null;
  readonly status?: string | null;
  readonly source?: string | null;
  readonly fundId?: string | null;
  readonly accountId?: string | null;
  readonly categoryId?: string | null;
  readonly from?: string | null;
  readonly to?: string | null;
  readonly needsReview?: boolean | null;
  /** FRD-A2: Draft or PendingApproval, or needs review (not rejected or cancelled). */
  readonly needsAction?: boolean | null;
  readonly search?: string | null;
  /** PTY: with `partyId` (or the association alone): the documents that name that party. */
  readonly partyType?: PartyType | null;
  readonly partyId?: string | null;
  /** The documents that pay this supplier or come from them. */
  readonly supplierId?: string | null;
  /** Only what the caller created. */
  readonly createdByMe?: boolean | null;
  readonly page?: number;
  readonly size?: number;
}

/** `CreateIncomeCommand` (`POST /incomes`, Draft). */
export interface CreateIncomeCommand {
  readonly date: string;
  readonly amount: number;
  readonly accountId: string | null;
  readonly categoryId: string | null;
  readonly paymentMethod: PaymentMethod | null;
  readonly sourceSupplierId: string | null;
  readonly sourceText: string | null;
  readonly reference: string | null;
  readonly notes: string | null;
  /** Rev. 2 (R2W6): collects an approved OwedToUs entry — the API forces the category «تحصيل مستحقات» and the party. */
  readonly settlesEntryId?: string | null;
  /** Whose money it is; a settlement has its entry's. */
  readonly fundId: string | null;
}

/** `CreateExpenseCommand` (`POST /expenses`, Draft). */
export interface CreateExpenseCommand {
  readonly date: string;
  readonly amount: number;
  readonly accountId: string | null;
  readonly categoryId: string | null;
  readonly paymentMethod: PaymentMethod | null;
  readonly payeeSupplierId: string | null;
  readonly payeeFamilyId: string | null;
  readonly payeeText: string | null;
  readonly reference: string | null;
  readonly notes: string | null;
  /** Rev. 2 (R2W6): pays an approved WeOwe entry — the API forces the category «سداد مستحقات» and the party. */
  readonly settlesEntryId?: string | null;
  readonly fundId: string | null;
}

/** `CreateTransferCommand` (`POST /transfers`, Draft) — one fund's money from one account to another; no category, no
 * payment-method rule (D-FIN-14). */
export interface CreateTransferCommand {
  readonly date: string;
  readonly amount: number;
  readonly fromAccountId: string | null;
  readonly toAccountId: string | null;
  readonly paymentMethod: PaymentMethod | null;
  readonly reference: string | null;
  readonly notes: string | null;
  readonly fundId: string | null;
}

/** `CreateFundTransferCommand` (`POST /fund-transfers`, Draft) — «تحويل بين الصناديق»: the money stays on its account and changes its
 * fund. */
export interface CreateFundTransferCommand {
  readonly date: string;
  readonly amount: number;
  readonly fundId: string;
  readonly toFundId: string;
  readonly accountId: string | null;
  readonly reference: string | null;
  readonly notes: string | null;
}

/** The endpoint's `UpdateRequest` (`PUT /transactions/{id}`, Draft only). Fields that do not apply to the document's type
 * are ignored by the server (a transfer uses `fromAccountId` / `toAccountId`). */
export interface UpdateTransactionRequest {
  readonly date: string;
  readonly amount: number;
  readonly accountId: string | null;
  readonly categoryId: string | null;
  readonly paymentMethod: PaymentMethod | null;
  readonly sourceSupplierId: string | null;
  readonly sourceText: string | null;
  readonly payeeSupplierId: string | null;
  readonly payeeFamilyId: string | null;
  readonly payeeText: string | null;
  readonly reference: string | null;
  readonly notes: string | null;
  readonly fromAccountId: string | null;
  readonly toAccountId: string | null;
  /** Null keeps the document's fund. */
  readonly fundId: string | null;
  readonly toFundId: string | null;
}

/** `TransactionHistoryItem` — `kind` `Status` (a status change) or `Audit` (a `shared.audit_logs` row of the document). */
export interface TransactionHistoryItem {
  readonly atUtc: string;
  readonly kind: string;
  readonly fromStatus: string | null;
  readonly toStatus: string | null;
  readonly employeeId: string | null;
  readonly employeeNameAr: string | null;
  readonly reason: string | null;
  readonly auditAction: string | null;
  readonly changedColumns: string | null;
}

/** The documents of `transactionIds`, or every one that waits on `fromFundId`. */
export type ChangeFundCommand = { readonly fundId: string } & ({ readonly transactionIds: readonly string[] } | { readonly fromFundId: string });

export interface ChangeFundResult {
  readonly moved: number;
  /** Left on the fund it had; `detail`: the reason, in Arabic. `number` is null for one the caller can't see. */
  readonly skipped: readonly { readonly id: string; readonly number: string | null; readonly code: string; readonly detail: string }[];
}
