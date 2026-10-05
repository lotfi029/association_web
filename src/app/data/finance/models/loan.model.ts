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

export interface CoverageLineItem {
  readonly seqNo: number;
  readonly applied: number;
  readonly completes: boolean;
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
}
