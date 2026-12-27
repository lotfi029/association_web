import { signal } from '@angular/core';
import { errorCode } from '@core/errors/api-error';

/** Why the general fund doesn't complete the payment: the caller may not use it, it lacks the money too, it is the short fund, or the
 * document is no payment. */
export type FundShortReason = 'NoAccess' | 'GeneralShort' | 'IsGeneral' | 'NotPayment';

/**
 * association_docs#157: 409 `Finance.FundShort`, what a fund lacks for one posting and what may be done about it. The figures are null
 * for a caller who may not see the fund's money, and the general fund's unless it is offered or is itself short.
 */
export interface FundShort {
  readonly fundName: string;
  readonly has: number | null;
  readonly needed: number | null;
  readonly missing: number | null;
  /** The fund's balance if the document is posted all the same. */
  readonly after: number | null;
  /** The general fund may add what is missing. */
  readonly canTakeRest: boolean;
  /** The fund may go below zero, once somebody confirms it. */
  readonly canGoBelowZero: boolean;
  readonly reason: FundShortReason | null;
  readonly generalName: string;
  readonly generalHas: number | null;
  readonly generalAfter: number | null;
  /** The general fund itself would go below zero. */
  readonly generalBelowZero: boolean;
}

/** The answer to a `FundShort`, sent with the same request again. `missing` is the figure the user saw: when more is missing by then,
 * the server asks again. */
export interface FundConsent {
  readonly missing: number;
  readonly fromGeneral: boolean;
  readonly generalBelowZero?: boolean;
}

/** The shortage a failed posting names, or null when it failed for something else. */
export function readFundShort(error: unknown): FundShort | null {
  return errorCode(error) === 'Finance.FundShort' ? (error as { readonly error: FundShort }).error : null;
}

/** One press whose fund may be short: the shortage it met, and the same call to send again with the answer. */
export class FundAsk {
  readonly short = signal<FundShort | null>(null);
  private again: ((consent: FundConsent) => Promise<void>) | null = null;

  /** True when `error` is a shortage: it is asked about, and `again` answers it. */
  met(error: unknown, again: (consent: FundConsent) => Promise<void>): boolean {
    const short = readFundShort(error);
    if (!short) return false;
    this.again = again;
    this.short.set(short);
    return true;
  }

  async accept(consent: FundConsent): Promise<void> {
    await this.again?.(consent);
  }

  clear(): void {
    this.again = null;
    this.short.set(null);
  }
}
