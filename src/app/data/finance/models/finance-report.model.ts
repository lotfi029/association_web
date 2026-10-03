/**
 * W11 (Finance 4). `/api/finance/reports/*` — read verbatim from `Finance.Contracts/Reports/ReportContracts.cs` and
 * `Finance.Infrastructure/Endpoints/FinanceReportEndpoints.cs`. Every report needs `Finance.Reports.View`; `?format=csv`
 * needs `Finance.Reports.Export` (403 `Report.ExportNotPermitted`) and answers a UTF-8-with-BOM file. Every report reads
 * Approved money only (the register lists every status) and is fund-scoped. All amounts are numbers with ≤ 2 decimals;
 * enums travel as names.
 */

export interface CategoryAmount {
  readonly categoryId: string | null;
  readonly categoryNameAr: string | null;
  readonly amount: number;
}

/** One account's movement over a period: opening (Σ ledger before From), in, out, closing (Σ ledger ≤ To). */
export interface AccountMovement {
  readonly accountId: string;
  readonly number: string;
  readonly nameAr: string;
  readonly type: string;
  readonly fundId: string;
  readonly opening: number;
  readonly in: number;
  readonly out: number;
  readonly closing: number;
  readonly rows: number;
}

/** `GET /reports/fund-statement?fundId&from&to`. Every amount is positive; the direction is in the name. */
export interface FundStatement {
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly fundKind: string;
  readonly from: string;
  readonly to: string;
  readonly opening: number;
  readonly newAccountOpenings: number;
  readonly income: number;
  readonly expense: number;
  readonly transfersIn: number;
  readonly transfersOut: number;
  readonly interFundIn: number;
  readonly interFundOut: number;
  readonly adjustmentsIn: number;
  readonly adjustmentsOut: number;
  readonly reversalsIn: number;
  readonly reversalsOut: number;
  readonly closing: number;
  readonly incomeByCategory: readonly CategoryAmount[];
  readonly expenseByCategory: readonly CategoryAmount[];
  readonly accounts: readonly AccountMovement[];
}

export interface AccountStatementRow {
  readonly ledgerEntryId: string;
  readonly date: string;
  readonly entryType: string;
  readonly amount: number;
  readonly running: number;
  readonly transactionId: string | null;
  readonly number: string | null;
  readonly transactionType: string | null;
  readonly categoryNameAr: string | null;
  readonly counterpartyAr: string | null;
  readonly reference: string | null;
}

/** `GET /reports/account-statement?accountId&from&to&page&size` (paged, size ≤ 200; ≤ 5000 with csv). */
export interface AccountStatement {
  readonly accountId: string;
  readonly number: string;
  readonly nameAr: string;
  readonly type: string;
  readonly fundId: string;
  readonly from: string;
  readonly to: string;
  readonly opening: number;
  readonly closing: number;
  readonly rows: readonly AccountStatementRow[];
  readonly totalCount: number;
  readonly page: number;
  readonly pageSize: number;
}

export interface AccountBalance {
  readonly accountId: string;
  readonly number: string;
  readonly nameAr: string;
  readonly type: string;
  readonly isActive: boolean;
  readonly balance: number;
}

export interface FundBalance {
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly fundKind: string;
  readonly cash: number;
  readonly bank: number;
  readonly total: number;
  readonly accounts: readonly AccountBalance[];
}

/** `GET /reports/balances?asOf&fundId`. */
export interface BalancesReport {
  readonly asOf: string;
  readonly cashTotal: number;
  readonly bankTotal: number;
  readonly total: number;
  readonly funds: readonly FundBalance[];
}

/** `GET /reports/cash-movement|bank-movement?from&to&fundId`. */
export interface MovementReport {
  readonly accountType: string;
  readonly from: string;
  readonly to: string;
  readonly opening: number;
  readonly in: number;
  readonly out: number;
  readonly closing: number;
  readonly accounts: readonly AccountMovement[];
}

export interface IncomeExpenseRow {
  readonly categoryId: string | null;
  readonly categoryNameAr: string | null;
  readonly direction: string;
  readonly month: string;
  readonly amount: number;
  readonly reversed: number;
}

export interface IncomeExpenseGroup {
  readonly id: string;
  readonly nameAr: string;
  readonly income: number;
  readonly expense: number;
}

/** `GET /reports/income-expense?from&to&fundId&accountId&categoryId&kitchenId`. */
export interface IncomeExpenseReport {
  readonly from: string;
  readonly to: string;
  readonly income: number;
  readonly expense: number;
  readonly reversedIncome: number;
  readonly reversedExpense: number;
  readonly rows: readonly IncomeExpenseRow[];
  readonly byFund: readonly IncomeExpenseGroup[];
  readonly byAccount: readonly IncomeExpenseGroup[];
}

export interface KitchenAmount {
  readonly id: string | null;
  readonly nameAr: string | null;
  readonly amount: number;
}

/** `GET /reports/kitchen?from&to&kitchenId&seasonId` — 404 `Finance.FundNotFound` when the Kitchen fund is outside scope. */
export interface KitchenFinanceReport {
  readonly fundId: string;
  readonly from: string;
  readonly to: string;
  readonly fundingReceived: number;
  readonly expense: number;
  readonly expenseByCategory: readonly CategoryAmount[];
  readonly byKitchen: readonly KitchenAmount[];
  readonly bySeason: readonly KitchenAmount[];
  readonly openAutoDrafts: number;
  readonly openAutoDraftsAmount: number;
  readonly needsReview: number;
  readonly balance: number;
  /** API RV5 (FIN-F4): the period's reversals of kitchen expenses / of funding, attributed through the original
   * document. `expense` and `fundingReceived` stay gross (they still equal the Kitchen-fund statement). Optional:
   * an API before RV5 does not send them. */
  readonly expenseReversed?: number;
  readonly fundingReversed?: number;
}

export interface SponsorshipReportRow {
  readonly id: string;
  readonly nameAr: string;
  readonly sponsorships: number;
  readonly expected: number;
  readonly dueToDate: number;
  readonly received: number;
  readonly remaining: number;
  readonly overdue: number;
  readonly overdueCount: number;
  readonly credit: number;
  readonly collectionRate: number;
}

/** `GET /reports/sponsorships?groupBy=sponsorship|sponsor|beneficiary&status&sponsorId&beneficiaryId`. */
export interface SponsorshipReport {
  readonly groupBy: string;
  readonly total: SponsorshipReportRow;
  readonly rows: readonly SponsorshipReportRow[];
}

export interface OverdueInstallmentRow {
  readonly sponsorshipId: string;
  readonly sponsorshipNumber: string;
  readonly sponsorNameAr: string;
  readonly beneficiaryNameAr: string;
  readonly seqNo: number;
  readonly dueDate: string;
  readonly graceDays: number;
  readonly daysOverdue: number;
  /** `1-30` / `31-60` / `61-90` / `90+`. */
  readonly bucket: string;
  readonly outstanding: number;
}

export interface AgingBucket {
  readonly bucket: string;
  readonly count: number;
  readonly amount: number;
}

/** `GET /reports/overdue-aging?sponsorId`. */
export interface OverdueAgingReport {
  readonly asOf: string;
  readonly buckets: readonly AgingBucket[];
  readonly count: number;
  readonly amount: number;
  readonly rows: readonly OverdueInstallmentRow[];
}

export interface RegisterRow {
  readonly id: string;
  readonly number: string;
  readonly type: string;
  readonly status: string;
  readonly date: string;
  readonly amount: number;
  readonly fundNameAr: string;
  readonly accountNameAr: string | null;
  readonly categoryNameAr: string | null;
  readonly isSystemGenerated: boolean;
  readonly needsReview: boolean;
  readonly createdByAr: string | null;
  readonly createdAtUtc: string;
  readonly submittedByAr: string | null;
  readonly submittedAtUtc: string | null;
  readonly approvedByAr: string | null;
  readonly approvedAtUtc: string | null;
  readonly rejectedByAr: string | null;
  readonly rejectedAtUtc: string | null;
  readonly cancelledByAr: string | null;
  readonly cancelledAtUtc: string | null;
}

/** `GET /reports/register?from&to&type&status&fundId&accountId&categoryId&kitchenId&seasonId&page&size` (paged). */
export interface RegisterPage {
  readonly rows: readonly RegisterRow[];
  readonly totalCount: number;
  readonly page: number;
  readonly pageSize: number;
}
