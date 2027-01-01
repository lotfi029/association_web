import { Location } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';

/** What the browser's script (`public/push-sw.js`) tells the open page of a press on a push. */
interface PushMessage {
  /** The id of the notification, or `LIST`. */
  readonly notification?: unknown;
}

/** For a push about no single notification: the bell's list. */
export const LIST = 'list';
/** Where the script opens the app when no window of it is open. */
const OPENED_AT = '/home';
/** Kept for this tab alone, so that the sign-in and a forced change of the password, also with the page read again, lead there. */
const KEPT = 'ams.push.opens';

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Only what this app opens itself. It is never followed as an address, so no link can lead anybody out of the app with it. */
const targetIn = (value: unknown): string | null => (typeof value === 'string' && (value === LIST || ID.test(value)) ? value : null);

/**
 * A press on a push (association_docs#310): which notification it leads to, until the shell of a signed-in person has opened it. The app
 * root starts it (`app.config.ts`), before the first page is chosen: it takes the notification off the address, and hears the script on
 * every page, `/login` too.
 */
@Injectable({ providedIn: 'root' })
export class PushClick {
  private readonly _waiting = signal<string | null>(targetIn(kept()));
  /** The id of the notification to open, or `LIST`. */
  readonly waiting = this._waiting.asReadonly();

  constructor() {
    const location = inject(Location);
    const [path, query] = location.path().split('?');
    const pressed = path === OPENED_AT ? new URLSearchParams(query).get('notification') : null;
    if (pressed !== null) {
      location.replaceState(OPENED_AT);
      this.lead(pressed);
    }
    navigator.serviceWorker?.addEventListener('message', ({ data }: MessageEvent<PushMessage | null>) => this.lead(data?.notification));
  }

  /** `target` is open, or will not be. A later press stays. */
  done(target: string): void {
    if (this._waiting() === target) this.wait(null);
  }

  private lead(to: unknown): void {
    const target = targetIn(to);
    if (target) this.wait(target);
  }

  private wait(target: string | null): void {
    this._waiting.set(target);
    try {
      if (target) sessionStorage.setItem(KEPT, target);
      else sessionStorage.removeItem(KEPT);
    } catch {
      // Storage unavailable: it is lost when the page is read again.
    }
  }
}

function kept(): string | null {
  try {
    return sessionStorage.getItem(KEPT);
  } catch {
    return null;
  }
}
