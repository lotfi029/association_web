// R2W1 — copied from association_api `Finance.Contracts/Loans/LoanReadContracts.cs` and `LoanContracts.cs` (finance-r2
// @ e761607). Enums travel as their names: `status` = LoanStatus, `figures.displayStatus` = LoanDisplayStatus,
// installment `state` = Paid|Partial|Late|Due|Upcoming, payment `check` = Ok|AmountDiffers. Dates are `yyyy-MM-dd`.

/** The sheet's figures of one loan (`LoanFiguresDto`); `paymentRatio` is a fraction. */
export interface LoanFigures {
  readonly collected: number;
  readonly remaining: number;
  readonly paidCount: number;
  readonly remainingCount: number;
  readonly paymentRatio: number;
  readonly dueToDate: number;
  readonly late: number;
  readonly requiredThisMonth: number;
  readonly amountThisMonth: number;
  readonly paidThisMonth: number;
  readonly firstUnpaid: string | null;
  readonly lastInstallmentDate: string;
  readonly displayStatus: string;
}

/** `LoanListItem`; `discountRate` is a fraction (0.1 = 10 %). */
export interface LoanListItem {
  readonly id: string;
  readonly number: string;
  readonly borrowerId: string;
  readonly borrowerName: string;
  readonly nationalId: string;
  readonly phone: string | null;
  readonly centerId: string;
  readonly centerNameAr: string;
  readonly villageId: string;
  readonly villageNameAr: string;
  readonly projectId: string;
  readonly projectNameAr: string;
  readonly productId: string;
  readonly productNameAr: string;
  readonly amount: number;
  readonly discountRate: number;
  readonly discountAmount: number;
  readonly netDue: number;
  readonly installmentCount: number;
  readonly installmentAmount: number;
  readonly lastInstallmentAmount: number;
  readonly registrationDate: string;
  readonly executionDateOverride: string | null;
  readonly executionDate: string;
  readonly status: string;
  readonly isConcurrent: boolean;
  readonly writtenOffAmount: number;
  readonly guarantorName: string | null;
  readonly guarantorNationalId: string | null;
  readonly guarantorPhone: string | null;
  readonly payoutTransactionId: string | null;
  readonly figures: LoanFigures;
  /** I-1: an existing loan entered with what was collected before the system (`POST /loans/opening`). */
  readonly isOpeningBalance: boolean;
  readonly openingAsOfDate: string | null;
}

export interface LoanInstallmentItem {
  readonly seqNo: number;
  readonly dueDate: string;
  readonly amount: number;
  readonly paidAmount: number;
  readonly state: string;
}

export interface LoanPaymentItem {
  readonly index: number;
  readonly transactionId: string;
  readonly number: string;
  readonly date: string;
  readonly amount: number;
  readonly scheduled: number;
  readonly documentStatus: string;
  readonly reversed: boolean;
  readonly needsReview: boolean;
  readonly notes: string | null;
  readonly check: string;
  /** The first installment of its live allocations (R2-FIX-1). */
  readonly installmentNo: number | null;
}

export interface LoanContactItem {
  readonly id: string;
  readonly reason: string;
  readonly outcome: string;
  readonly followUpOn: string | null;
  readonly note: string | null;
  readonly contactedBy: string;
  readonly contactedByName: string;
  readonly contactedAtUtc: string;
}

/** `GET /loans/{id}` (= `/statement`). */
export interface LoanDetail {
  readonly loan: LoanListItem;
  readonly payoutNumber: string | null;
  readonly cancelReason: string | null;
  readonly notes: string | null;
  readonly schedule: readonly LoanInstallmentItem[];
  readonly payments: readonly LoanPaymentItem[];
  readonly contacts: readonly LoanContactItem[];
  /** I-1: the collected-before-the-system figure, its date, and the server's line «محصّل قبل البدء — … حتى …». */
  readonly openingCollected: number;
  readonly openingAsOfDate: string | null;
  readonly openingLine: string | null;
}

export interface LoanListFilters {
  readonly centerId?: string | null;
  readonly villageId?: string | null;
  readonly projectId?: string | null;
  readonly productId?: string | null;
  readonly borrowerId?: string | null;
  /** The display status (LoanDisplayStatus). */
  readonly status?: string | null;
  /** The stored lifecycle (LoanStatus). */
  readonly lifecycle?: string | null;
  readonly search?: string | null;
  /** 0-based (`ServerPaging.params()`). */
  readonly page?: number | null;
  readonly pageSize?: number | null;
}

export interface GuarantorInput {
  readonly name: string;
  readonly nationalId: string | null;
  readonly phone: string | null;
}

export interface NewBorrowerInput {
  readonly fullName: string;
  readonly nationalId: string;
  readonly phone: string | null;
  readonly centerId: string;
  readonly villageId: string;
  readonly beneficiaryId: string | null;
  readonly notes: string | null;
}

/** `RegisterLoanCommand`: exactly one of `borrowerId` / `newBorrower`. */
export interface RegisterLoanCommand {
  readonly borrowerId: string | null;
  readonly newBorrower: NewBorrowerInput | null;
  readonly productId: string;
  readonly projectId: string;
  readonly registrationDate: string;
  readonly executionDateOverride: string | null;
  readonly guarantor: GuarantorInput | null;
  readonly notes: string | null;
}

/** I-1 `POST /loans/opening` (`RegisterOpeningLoanCommand`, Loans.Setup): 0 ≤ `collectedToDate` < netDue; `asOfDate`
 * not in the future and not before the execution date. No payout — the money left before the system. */
export interface RegisterOpeningLoanCommand extends RegisterLoanCommand {
  readonly collectedToDate: number;
  readonly asOfDate: string;
}

/** I-1 `PUT /loans/{id}/opening` (`OpeningRequest`, Loans.Setup) → 204 / 409 `Loan.OpeningLocked`. */
export interface OpeningRequest {
  readonly projectId: string;
  readonly registrationDate: string;
  readonly executionDateOverride: string | null;
  readonly guarantor: GuarantorInput | null;
  readonly notes: string | null;
  readonly collectedToDate: number;
  readonly asOfDate: string;
}

/** `PUT /loans/{id}` (`LoanEndpoints.LoanRequest`). */
export interface UpdateLoanRequest {
  readonly projectId: string;
  readonly registrationDate: string;
  readonly executionDateOverride: string | null;
  readonly guarantor: GuarantorInput | null;
  readonly notes: string | null;
}

/** `POST /loans/{id}/payout` (`PayoutRequest`: the field is `method`, C10). */
export interface PayoutRequest {
  readonly accountId: string;
  readonly date: string | null;
  readonly method: string | null;
  readonly reference: string | null;
}

export interface LoanDocumentResult {
  readonly transactionId: string;
  readonly number: string;
}

/** One installment a collection covers; `paidBefore` = what it already had (I-5). The wording is the server's
 * `sentence` («يغطي باقي القسط 5 (600) و 300 من القسط 6») — the web never builds it. */
export interface CoverageLineItem {
  readonly seqNo: number;
  readonly applied: number;
  readonly completes: boolean;
  readonly paidBefore: number;
}

// ─── A-2 «تنتظر اعتمادك» (`GET /loans/pending`, R2-FIX-1 `LoanPendingWork`) ─────────────────────────────────────

/** A section is `null` when the caller lacks its permission; `count` = the actionable rows only. */
export interface LoanPendingWork {
  readonly payouts: readonly PendingLoanPayout[] | null;
  readonly collections: readonly PendingLoanCollection[] | null;
  readonly reviewed: readonly ReviewPendingCollection[] | null;
  readonly concurrentLoans: readonly PendingConcurrentLoan[] | null;
  readonly writeOffs: readonly PendingLoanWriteOff[] | null;
  readonly count: number;
}

export interface PendingLoanPayout {
  readonly transactionId: string;
  readonly number: string;
  readonly date: string;
  readonly loanId: string;
  readonly loanNumber: string;
  readonly borrowerName: string;
  readonly amount: number;
  readonly installmentCount: number;
  readonly installmentAmount: number;
  readonly canApprove: boolean;
}

export interface PendingLoanCollection {
  readonly transactionId: string;
  readonly number: string;
  readonly date: string;
  readonly loanId: string;
  readonly loanNumber: string;
  readonly borrowerName: string;
  readonly amount: number;
  readonly scheduledInstallment: number;
  readonly coverage: readonly CoverageLineItem[];
  readonly sentence: string;
  readonly needsReview: boolean;
  readonly otherPendingOnLoan: number;
  readonly canApprove: boolean;
}

/** An approved collection flagged `needsReview` — acted on with `POST /loans/collections/{id}/review`. */
export interface ReviewPendingCollection {
  readonly transactionId: string;
  readonly number: string;
  readonly date: string;
  readonly loanId: string;
  readonly loanNumber: string;
  readonly borrowerName: string;
  readonly amount: number;
  readonly scheduledInstallment: number;
  readonly reason: string | null;
  readonly canApprove: boolean;
}

export interface BorrowerOtherLoan {
  readonly loanId: string;
  readonly number: string;
  readonly status: string;
  readonly netDue: number;
  readonly remaining: number;
}

export interface PendingConcurrentLoan {
  readonly loanId: string;
  readonly number: string;
  readonly borrowerId: string;
  readonly borrowerName: string;
  readonly productNameAr: string;
  readonly amount: number;
  readonly netDue: number;
  readonly registrationDate: string;
  readonly isOpeningBalance: boolean;
  readonly otherLoans: readonly BorrowerOtherLoan[];
  readonly canApprove: boolean;
}

export interface PendingLoanWriteOff {
  readonly entryId: string;
  readonly number: string;
  readonly date: string;
  readonly loanId: string;
  readonly loanNumber: string;
  readonly borrowerName: string;
  readonly amount: number;
  readonly remainingNow: number;
  readonly stale: boolean;
  readonly canApprove: boolean;
}

/** `GET /loans/{id}/collections/preview` — always 200; `check` is Ok, AmountDiffers or a blocking code (C9). */
export interface LoanCollectionPreview {
  readonly scheduledInstallment: number;
  readonly nextInstallmentNo: number;
  readonly coverage: readonly CoverageLineItem[];
  readonly sentence: string;
  readonly installmentsLeftAfter: number;
  readonly remaining: number;
  readonly pendingCollections: number;
  readonly remainingAfter: number;
  readonly check: string;
}

/** `POST /loans/{id}/collections` (`CollectionRequest`: `method`, C10). */
export interface CollectionRequest {
  readonly date: string;
  readonly amount: number;
  readonly accountId: string;
  readonly method: string | null;
  readonly notes: string | null;
}

export interface LoanCollectionResult {
  readonly transactionId: string;
  readonly number: string;
  readonly needsReview: boolean;
  readonly preview: LoanCollectionPreview;
}

export interface ContactRequest {
  readonly reason: string;
  readonly outcome: string;
  readonly followUpOn: string | null;
  readonly note: string | null;
}

// ─── dashboard and fund summary ─────────────────────────────────────────────────────────────────────────────────
export interface LoanOverallKpis {
  readonly borrowers: number;
  readonly funding: number;
  readonly netDue: number;
  readonly collected: number;
  readonly remaining: number;
  readonly collectionRate: number;
}

export interface LoanMonthKpis {
  readonly borrowersRequired: number;
  readonly amountRequired: number;
  readonly collectedThisMonth: number;
  readonly achievement: number;
  readonly lateBorrowers: number;
  readonly needingReview: number;
}

export interface LoanRequiredRow {
  readonly loanId: string;
  readonly number: string;
  readonly borrowerName: string;
  readonly nationalId: string;
  readonly phone: string | null;
  readonly centerNameAr: string;
  readonly villageNameAr: string;
  readonly productNameAr: string;
  readonly requiredThisMonth: number;
  readonly late: number;
  readonly amountThisMonth: number;
  readonly paidThisMonth: number;
  readonly firstUnpaid: string | null;
}

export interface LoanGroupRow {
  readonly id: string;
  readonly nameAr: string;
  readonly count: number;
  readonly funding: number;
  readonly netDue: number;
  readonly collected: number;
  readonly remaining: number;
  readonly collectionRate: number;
  readonly requiredThisMonth: number;
  readonly late: number;
}

export interface LoanMonthRow {
  readonly year: number;
  readonly month: number;
  readonly amount: number;
  readonly count: number;
}

export interface LoanLateRow {
  readonly loanId: string;
  readonly number: string;
  readonly borrowerName: string;
  readonly phone: string | null;
  readonly late: number;
  readonly remaining: number;
  readonly firstUnpaid: string | null;
}

export interface LoanDashboard {
  readonly today: string;
  readonly overall: LoanOverallKpis;
  readonly month: LoanMonthKpis;
  readonly requiredThisMonth: readonly LoanRequiredRow[];
  readonly byCenter: readonly LoanGroupRow[];
  readonly byVillage: readonly LoanGroupRow[];
  readonly byProject: readonly LoanGroupRow[];
  readonly statusCounts: Readonly<Record<string, number>>;
  readonly last12Months: readonly LoanMonthRow[];
  readonly topLate: readonly LoanLateRow[];
}

export interface LoanDonorRow {
  readonly supplierId: string | null;
  readonly name: string;
  readonly amount: number;
  readonly count: number;
}

export interface LoanFundSummary {
  readonly from: string;
  readonly to: string;
  readonly accountId: string | null;
  readonly openingCash: number;
  readonly donations: number;
  readonly collections: number;
  readonly payouts: number;
  readonly otherIncome: number;
  readonly otherExpenses: number;
  readonly transfersAndAdjustments: number;
  readonly reversals: number;
  readonly closingCash: number;
  readonly outstandingWithBorrowers: number;
  readonly grants: number;
  readonly writeOffs: number;
  readonly donors: readonly LoanDonorRow[];
  /** R2-FIX-1 (I-1 / W-3): the existing loans' part of `outstandingWithBorrowers`, as of `to`. */
  readonly openingLoans: number;
}

// ─── A-3 «التحصيلات» (`GET /loans/collections`, R2-FIX-1 `LoanCollectionPage`; `check` = Ok | AmountDiffers, R2-FIX-2) ──

export interface LoanCollectionRow {
  readonly transactionId: string;
  readonly number: string;
  readonly date: string;
  readonly loanId: string;
  readonly loanNumber: string;
  readonly borrowerId: string;
  readonly borrowerName: string;
  readonly nationalId: string;
  readonly villageId: string;
  readonly villageNameAr: string;
  readonly installmentNo: number | null;
  readonly amount: number;
  readonly scheduledInstallment: number;
  readonly check: string;
  /** The document's TransactionStatus. */
  readonly status: string;
  readonly needsReview: boolean;
  readonly reversed: boolean;
}

/** 1-based `page` (≥ 1), `pageSize` 1–200 (default 50); `X-Total-Count` = `totalCount`. */
export interface LoanCollectionPage {
  readonly items: readonly LoanCollectionRow[];
  readonly totalCount: number;
  readonly page: number;
  readonly pageSize: number;
}

/**
 * LOAN-DELIVERY (API `docs/LOAN-READINESS-CONTRACT.md`): `GET /api/finance/loans/readiness` (`Finance.Loans.View`).
 * `loanFundId` null = the loan fund is missing or inactive (then `inScope` is false too); `inScope` = AllFunds or a
 * FundAccess row on the loan fund. The account figures cover the loan fund's active accounts — 0 / null / null when not
 * in scope; an available amount is balance − pending outflow, and `largestAccountAvailable` is what one payout can draw.
 * The three setup counts are not fund-scoped.
 */
export interface LoanReadiness {
  readonly loanFundId: string | null;
  readonly inScope: boolean;
  readonly activeAccounts: number;
  readonly availableBalance: number | null;
  readonly largestAccountAvailable: number | null;
  readonly activeProducts: number;
  readonly centersWithActiveVillage: number;
  readonly activeProjects: number;
}
