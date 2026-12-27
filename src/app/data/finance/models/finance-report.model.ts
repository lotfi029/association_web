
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
  /** The fund whose part of the account this is; null when the figures are the whole account's. */
  readonly fundId: string | null;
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
  /** The document is of a fund the caller may not see: only the type, the date, the amount and the balance are sent, and
   * `counterpartyAr` says so. An older API does not send it. */
  readonly otherFund?: boolean;
  /** Whose money moved; null for another fund's movement. */
  readonly fundNameAr?: string | null;
  /** A starting balance only: who entered it, and when. */
  readonly enteredByNameAr?: string | null;
  readonly enteredAtUtc?: string | null;
}

/** `GET /reports/account-statement?accountId&from&to&page&size` (paged, size ≤ 200; ≤ 5000 with csv). */
export interface AccountStatement {
  readonly accountId: string;
  readonly number: string;
  readonly nameAr: string;
  readonly type: string;
  readonly from: string;
  readonly to: string;
  readonly opening: number;
  readonly closing: number;
  readonly rows: readonly AccountStatementRow[];
  readonly totalCount: number;
  readonly page: number;
  readonly pageSize: number;
}

/** An account inside a fund: the fund's part of it. */
export interface AccountBalance {
  readonly accountId: string;
  readonly number: string;
  readonly nameAr: string;
  readonly type: string;
  readonly isActive: boolean;
  readonly balance: number;
}

export interface FundBalance {
  /** Set on a program's pocket: a part of that fund's line. */
  readonly parentFundId?: string | null;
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
  /** Set on a program's pocket: a part of that fund's line. */
  readonly parentFundId?: string | null;
  readonly id: string;
  readonly nameAr: string;
  readonly income: number;
  readonly expense: number;
}

/** `GET /reports/income-expense?from&to&fundId&accountId&categoryId`. */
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

/** `GET /reports/kitchen?from&to&fundId` (PNK D14: one fund, the Kitchen fund when none) — 404 `Finance.FundNotFound` when the fund is outside scope. */
export interface KitchenFinanceReport {
  readonly fundId: string;
  readonly from: string;
  readonly to: string;
  readonly fundingReceived: number;
  readonly expense: number;
  readonly expenseByCategory: readonly CategoryAmount[];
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

/** `opening + net + other = closing` and `net = income − expense`. `other` is every other movement: transfers, loans, count
 * differences, starting balances, and a reversed document and its reversal, each on its own date. */
export interface SummaryFigures {
  readonly opening: number;
  readonly income: number;
  readonly expense: number;
  readonly net: number;
  readonly other: number;
  readonly closing: number;
}

export interface SummaryFund extends SummaryFigures {
  /** Set on a program's pocket: a part of that fund's line. */
  readonly parentFundId?: string | null;
  readonly fundId: string;
  readonly fundNameAr: string;
}

/** `opening` and `closing` are the part of the funds shown, not the account's own balance. */
export interface SummaryAccount {
  readonly accountId: string;
  readonly number: string;
  readonly nameAr: string;
  readonly type: string;
  readonly opening: number;
  readonly closing: number;
}

/** `required`: the installments due in the period; `collected`: the collections dated in it; `difference` = required −
 * collected, below zero when more was collected. */
export interface SummaryLoans {
  readonly required: number;
  readonly collected: number;
  readonly difference: number;
}

/** `GET /reports/summary?from&to&fundId`. `loans` is null when the caller may not see the loan fund's figures, or asked for
 * another fund. */
export interface SummaryReport {
  readonly from: string;
  readonly to: string;
  readonly funds: readonly SummaryFund[];
  readonly total: SummaryFigures;
  readonly accounts: readonly SummaryAccount[];
  readonly cashOpening: number;
  readonly cashClosing: number;
  readonly bankOpening: number;
  readonly bankClosing: number;
  readonly loans: SummaryLoans | null;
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
  readonly source: string;
}

/** `GET /reports/register?from&to&type&status&source&fundId&accountId&categoryId&page&size` (paged). */
export interface RegisterPage {
  readonly rows: readonly RegisterRow[];
  readonly totalCount: number;
  readonly page: number;
  readonly pageSize: number;
}
