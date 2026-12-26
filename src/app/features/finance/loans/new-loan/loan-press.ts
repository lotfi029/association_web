import { signal } from '@angular/core';

/** The API calls of one new loan. */
export interface LoanPressCalls {
  register(): Promise<string>;
  /** The loan the last `register` made when its answer was lost, or null when there is none. */
  find(): Promise<string | null>;
  /** Makes the payout and posts it at once. */
  payNow(id: string): Promise<void>;
  /** Makes the payout and leaves it waiting (`asDraft`). */
  keepPayout(id: string): Promise<void>;
  /** Posts the waiting payout. */
  postPayout(id: string): Promise<void>;
  /** The loan's stored status. */
  status(id: string): Promise<string>;
  /** The failed call has no answer of the API's own, so it may have acted. */
  unanswered(error: unknown): boolean;
}

/** What one press sends. */
export interface LoanPressed {
  readonly pay: boolean;
  /** An account is chosen: a loan that is not paid out leaves its payout waiting. */
  readonly keep: boolean;
  /** The loan's own fields as one comparable text. */
  readonly fields: string;
}

export type LoanPressResult =
  | { readonly kind: 'paid'; readonly id: string }
  | { readonly kind: 'waiting'; readonly id: string }
  /** `earlier`: an earlier press whose answer was lost made it, with other fields than the form has now. */
  | { readonly kind: 'registered'; readonly id: string; readonly earlier: boolean }
  /** Registered, and the payout did not go through. `waiting`: it is kept as the loan's waiting payout. `unsure`: the loan
   * could not be read, so it may be paid out. */
  | { readonly kind: 'refused'; readonly id: string; readonly error: unknown; readonly waiting: boolean; readonly unsure: boolean }
  /** Not registered; `unsure`: it may be, and the next press looks for it first. */
  | { readonly kind: 'failed'; readonly error: unknown; readonly unsure: boolean };

const PAID_OUT: readonly string[] = ['Active', 'Paid'];

/**
 * One new loan, from its first press to its payout: register, then pay out. The id is kept the moment the registration
 * answers, so a later press never registers again; a registration with no answer is looked for first. A refused payout
 * stays as the loan's one waiting payout. After any failure the loan is read: an answer lost on the way back is a loan
 * paid out, not an error, and never a second payout.
 */
export class LoanPress {
  readonly running = signal(false);
  readonly id = signal<string | null>(null);
  /** The fields of a registration that has no answer. */
  private lost: string | null = null;
  /** A payout was tried: the loan's status is read before anything else is done. */
  private tried = false;

  constructor(private readonly calls: LoanPressCalls) {}

  /** Null: another press is running. */
  async press(want: LoanPressed): Promise<LoanPressResult | null> {
    if (this.running()) return null;
    this.running.set(true);
    try {
      return await this.go(want);
    } finally {
      this.running.set(false);
    }
  }

  private async go({ pay, keep, fields }: LoanPressed): Promise<LoanPressResult> {
    const known = this.id();
    if (known !== null) return this.payOut(known, pay, keep);
    if (this.lost !== null) {
      const sent = this.lost;
      let found: string | null;
      try {
        found = await this.calls.find();
      } catch (error: unknown) {
        return { kind: 'failed', error, unsure: true };
      }
      this.lost = null;
      if (found !== null) {
        this.id.set(found);
        return sent === fields ? this.payOut(found, pay, keep) : { kind: 'registered', id: found, earlier: true };
      }
    }
    try {
      this.id.set(await this.calls.register());
    } catch (error: unknown) {
      if (!this.calls.unanswered(error)) return { kind: 'failed', error, unsure: false };
      const found = await this.calls.find().catch(() => null);
      if (found === null) {
        this.lost = fields;
        return { kind: 'failed', error, unsure: true };
      }
      this.id.set(found);
    }
    return this.payOut(this.id()!, pay, keep);
  }

  private async payOut(id: string, pay: boolean, keep: boolean): Promise<LoanPressResult> {
    if (!pay && !keep) return { kind: 'registered', id, earlier: false };
    try {
      const status = this.tried ? await this.calls.status(id) : 'Draft';
      if (PAID_OUT.includes(status)) return { kind: 'paid', id };
      const waiting = status === 'PayoutPending';
      if (waiting && !pay) return { kind: 'waiting', id };
      this.tried = true;
      await (waiting ? this.calls.postPayout(id) : pay ? this.calls.payNow(id) : this.calls.keepPayout(id));
      return { kind: pay ? 'paid' : 'waiting', id };
    } catch (error: unknown) {
      return this.refused(id, error, pay);
    }
  }

  private async refused(id: string, error: unknown, pay: boolean): Promise<LoanPressResult> {
    let status: string;
    try {
      status = await this.calls.status(id);
    } catch {
      return { kind: 'refused', id, error, waiting: false, unsure: true };
    }
    if (PAID_OUT.includes(status)) return { kind: 'paid', id };
    if (status === 'PayoutPending') return pay ? { kind: 'refused', id, error, waiting: true, unsure: false } : { kind: 'waiting', id };
    if (!pay || status !== 'Draft') return { kind: 'refused', id, error, waiting: false, unsure: false };
    const waiting = await this.calls.keepPayout(id).then(
      () => true,
      () => false,
    );
    return { kind: 'refused', id, error, waiting, unsure: false };
  }
}
