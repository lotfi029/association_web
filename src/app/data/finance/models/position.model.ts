// R2W1 — copied from association_api `Finance.Contracts/Reports/PositionContracts.cs` (finance-r2 @ e761607):
// `GET /api/finance/reports/position?asOf` «ما نملكه وما علينا», per fund + total, already FundAccess-scoped.

export interface PositionFundRow {
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly fundKind: string;
  readonly cash: number;
  readonly loans: number;
  readonly assets: number;
  readonly owedToUs: number;
  readonly weOwe: number;
  readonly net: number;
}

export interface PositionReport {
  readonly asOf: string;
  readonly funds: readonly PositionFundRow[];
  readonly cash: number;
  readonly loans: number;
  readonly assets: number;
  readonly owedToUs: number;
  readonly weOwe: number;
  readonly net: number;
}
