/**
 * association_docs#138: `GET <record>/fund-check` - does the record's fund cover what the record is about to send? A warning
 * only. `amount` is the saved record's own. `balance`, `waiting` and `missing` are null together (never 0) for a caller who may
 * not see the fund's money; `enough` is told to everyone who reads the record.
 */
export interface FundCheck {
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly isActive: boolean;
  readonly amount: number | null;
  readonly balance: number | null;
  readonly waiting: number | null;
  readonly missing: number | null;
  readonly enough: boolean;
}
