import { signal } from '@angular/core';
import { type Observable, defer, tap } from 'rxjs';
import { newUuid } from '@util/uuid';
import { hasCode } from './api-error';
import { noAnswer } from './lost-answer';

/** The API did a step for this number before, and the request is now another one: nothing was done again. */
export const savedBefore = (e: unknown): boolean => hasCode(e, 'Kitchen.RequestAlreadySaved');

/**
 * The one-time number of one step of one record: the API does a step once for it, and answers a repeat as it answered first.
 * It is kept after a lost answer and after a refusal, and is new after a success and after `savedBefore`: the next press is
 * then a step of its own. The window calls `renew()` when it opens again, and when what it reads shows that a step whose
 * answer was lost was done.
 */
export class RequestKey {
  private value = newUuid();
  private readonly lost = signal<unknown>(null);
  /** The request whose answer was lost, as it was sent; null when there is none. */
  readonly unanswered = this.lost.asReadonly();

  renew(): void {
    this.value = newUuid();
    this.lost.set(null);
  }

  /** The number the next call goes with. */
  get number(): string {
    return this.value;
  }
  /** The number that was sent is still the one held: only then is pressing again safe. */
  holds(sent: string): boolean {
    return this.value === sent;
  }

  /** Makes the call with the number. An answer that comes after the number was renewed changes nothing. */
  send<T>(call: (key: string) => Observable<T>, request?: unknown): Observable<T> {
    return defer(() => {
      const sent = this.value;
      const settle = (done: boolean, lost: boolean): void => {
        if (!this.holds(sent)) return;
        if (done) this.renew();
        else this.lost.set(lost ? (request ?? null) : null);
      };
      return call(sent).pipe(tap({ next: () => settle(true, false), error: (e: unknown) => settle(savedBefore(e), noAnswer(e)) }));
    });
  }

  /** This is the very request whose answer was lost. It goes again as it was: what the window reads now may already count it. */
  repeats(request: unknown): boolean {
    return this.lost() !== null && JSON.stringify(this.lost()) === JSON.stringify(request);
  }
}
