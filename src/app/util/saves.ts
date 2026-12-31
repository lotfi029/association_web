import { Injectable } from '@angular/core';

/**
 * What the person's work is sending to the API now. In `util`, for the windows of `ui` and the shell both read it; `core/http/saves.interceptor.ts`
 * fills it.
 */
@Injectable({ providedIn: 'root' })
export class Saves {
  private underway = 0;
  private _done = 0;

  /** Something is on its way to be saved. */
  any(): boolean {
    return this.underway > 0;
  }

  /** How many went through so far. */
  done(): number {
    return this._done;
  }

  began(): void {
    this.underway++;
  }

  ended(): void {
    this.underway--;
  }

  wentThrough(): void {
    this._done++;
  }
}
