/**
 * W8 (Finance 1). `GET /api/finance/dashboard` (`Finance.Dashboard.View`) — read verbatim from
 * `Finance.Contracts/Reports/ReportContracts.cs` (`FinanceDashboard`, `FundBalance`, `AccountBalance`, `StaleAccount`).
 * Every figure is over the caller's fund scope; money has at most 2 decimals; `lastReconciled` is a `DateOnly` or null.
 */
export interface FinanceAccountBalance {
  readonly accountId: string;
  readonly number: string;
  readonly nameAr: string;
  readonly type: string;
  readonly isActive: boolean;
  readonly balance: number;
}

export interface FinanceFundBalance {
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly fundKind: string;
  readonly cash: number;
  readonly bank: number;
  readonly total: number;
  readonly accounts: readonly FinanceAccountBalance[];
}

export interface FinanceStaleAccount {
  readonly accountId: string;
  readonly number: string;
  readonly nameAr: string;
  readonly type: string;
  readonly lastReconciled: string | null;
}

export interface FinanceDashboard {
  readonly funds: readonly FinanceFundBalance[];
  readonly cashTotal: number;
  readonly bankTotal: number;
  readonly pendingApprovals: number;
  readonly pendingApprovalsAmount: number;
  /** FIX-S1: late legacy installments + late Monthly sponsor-months (the latter also in `overdueSponsorMonths`). */
  readonly overdueInstallments: number;
  readonly overdueAmount: number;
  readonly draftsAwaitingAccount: number;
  readonly draftsAwaitingAccountAmount: number;
  readonly needsReview: number;
  readonly accountsNotReconciled: readonly FinanceStaleAccount[];
  readonly overdueSponsorMonths?: number;
  readonly overdueSponsorMonthsAmount?: number;
}
