/** What a fund picker reads of a fund. A pocket is a sponsorship program's money, inside the fund that serves the programs. */
export interface FundNode {
  readonly id: string;
  readonly nameAr: string;
  readonly isActive: boolean;
  readonly parentFundId?: string | null;
  /** The fund's own money, without its pockets'. */
  readonly balance?: number;
}

/** The funds a list or a filter shows: the pockets stay inside theirs. A pocket whose fund the caller does not see stands alone. */
export function topFunds<T extends FundNode>(funds: readonly T[]): readonly T[] {
  return funds.filter((f) => !f.parentFundId || !funds.some((p) => p.id === f.parentFundId));
}

export function pocketsOf<T extends FundNode>(funds: readonly T[], fundId: string | null | undefined): readonly T[] {
  return fundId ? funds.filter((f) => f.parentFundId === fundId) : [];
}

export function isPocket(funds: readonly FundNode[], fundId: string | null | undefined): boolean {
  return !!fundId && !!funds.find((f) => f.id === fundId)?.parentFundId;
}

/** The fund was picked and its program was not. The fund itself is a choice only while money of no program is left in it. */
export function needsProgram(funds: readonly FundNode[], fundId: string | null | undefined): boolean {
  const fund = fundId ? funds.find((f) => f.id === fundId) : undefined;
  return !!fund && !fund.balance && pocketsOf(funds, fund.id).length > 0;
}

export const PICK_PROGRAM = 'اختر البرنامج داخل «صندوق الكفالات».';
