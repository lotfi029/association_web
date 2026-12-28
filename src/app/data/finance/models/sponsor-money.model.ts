/** `GET /api/finance/sponsors/{supplierId}/money` (association_docs#223). Every amount is null, never 0, without `Finance.Transactions.View`. */
export interface SponsorMoney {
  readonly supplierId: string;
  /** Posted receipts that name the sponsor, less the reversed ones. */
  readonly paidIn: number | null;
  /** Receipts not posted yet. */
  readonly waiting: number | null;
  readonly lastPaidOn: string | null;
  readonly funds: readonly SponsorFundMoney[];
}

export interface SponsorFundMoney {
  readonly fundId: string;
  readonly code: string;
  readonly nameAr: string;
  /** A sponsorship program's pocket. */
  readonly isProgram: boolean;
  readonly isActive: boolean;
  readonly paidIn: number | null;
  /** All the program spent, from the money of everyone who pays into it; null for any other fund. */
  readonly programSpent: number | null;
}
