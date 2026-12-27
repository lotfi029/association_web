// R2W1 — copied from association_api `Finance.Contracts/Reports/PositionContracts.cs` (finance-r2 @ e761607):
// `GET /api/finance/reports/position?asOf` «ما نملكه وما علينا», per fund + total, already FundAccess-scoped.
// RAP (2026-12): no `assets` any more; net = cash + loans + owedToUs − weOwe.

export interface PositionFundRow {
  /** Set on a program's pocket: a part of that fund's line. */
  readonly parentFundId?: string | null;
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly fundKind: string;
  readonly cash: number;
  readonly loans: number;
  readonly owedToUs: number;
  readonly weOwe: number;
  readonly net: number;
  /** R2-FIX-1 (I-1 / W-3): the part of `loans` that is existing loans («منها قروض قائمة عند البدء»). */
  readonly openingLoans: number;
}

export interface PositionReport {
  readonly asOf: string;
  readonly funds: readonly PositionFundRow[];
  readonly cash: number;
  readonly loans: number;
  readonly owedToUs: number;
  readonly weOwe: number;
  readonly net: number;
  /** Inside `loans` (and `net`), as of `asOf`. */
  readonly openingLoans: number;
}
