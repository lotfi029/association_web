import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { RefreshCoordinator } from './refresh-coordinator';
import { TokenStore } from './token-store';

/** SEC-3: signed out after this long with no activity in any tab of the browser (the API's `Auth:IdleMinutes`). */
export const IDLE_TIMEOUT_MS = 30 * 60_000;
/** The warning dialog opens this long before the time-out. */
export const IDLE_WARNING_MS = 28 * 60_000;
/** While the user is active, the session is renewed once the last token is this old - so a long form typed with no
 * request in between never outlives the cookie's 30-minute idle window. */
export const KEEP_ALIVE_AFTER_MS = 5 * 60_000;
/** Activity is posted to the other tabs at most this often. */
const ACTIVITY_POST_MS = 15_000;
const TICK_MS = 1_000;
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'mousemove'] as const;

export type IdleEnd = 'idle' | 'session-expired';

/**
 * The idle clock of a signed-in shell (SEC-3). Activity anywhere in the browser (shared on `ams.auth`) resets it; at
 * 28 minutes `warningLeftMs` turns non-null (the shell's dialog), at 30 the shell signs out with «تم تسجيل خروجك لعدم
 * النشاط». While the dialog is open only its button (`extend()`) counts as activity - a stray mouse move must not hide
 * it. The session's one-work-day end is reported the same way (`session-expired`).
 */
@Injectable({ providedIn: 'root' })
export class IdleService {
  private readonly tokenStore = inject(TokenStore);
  private readonly refreshCoordinator = inject(RefreshCoordinator);
  private readonly destroyRef = inject(DestroyRef);

  private readonly _warningLeftMs = signal<number | null>(null);
  readonly warningLeftMs = this._warningLeftMs.asReadonly();

  private lastActivity = Date.now();
  private lastPosted = 0;
  private keepingAlive = false;
  private stopFn: (() => void) | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => this.stop());
  }

  start(onEnd: (reason: IdleEnd) => void): void {
    this.stop();
    this.lastActivity = Date.now();
    this._warningLeftMs.set(null);
    const onActivity = () => this.activity();
    const unlisten = this.tokenStore.listen((message) => {
      if (message.type === 'activity' && message.at > this.lastActivity) {
        this.lastActivity = message.at;
        this._warningLeftMs.set(null);
      }
    });
    const timer = setInterval(() => {
      const reason = this.check();
      if (reason) {
        this.stop();
        onEnd(reason);
      }
    }, TICK_MS);
    if (typeof window !== 'undefined') {
      for (const name of ACTIVITY_EVENTS) window.addEventListener(name, onActivity, { passive: true, capture: true });
    }
    this.stopFn = () => {
      clearInterval(timer);
      unlisten();
      if (typeof window !== 'undefined') {
        for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, onActivity, { capture: true });
      }
    };
  }

  stop(): void {
    this.stopFn?.();
    this.stopFn = null;
    this._warningLeftMs.set(null);
  }

  /** «متابعة العمل» in the warning dialog. */
  extend(): void {
    this._warningLeftMs.set(null);
    this.touch(true);
  }

  /** The tick's decision, exposed for the spec. */
  check(now = Date.now()): IdleEnd | null {
    if (!this.tokenStore.isAuthenticated()) return null;
    if (this.tokenStore.isSessionExpired()) return 'session-expired';
    const idle = now - this.lastActivity;
    if (idle >= IDLE_TIMEOUT_MS) return 'idle';
    this._warningLeftMs.set(idle >= IDLE_WARNING_MS ? IDLE_TIMEOUT_MS - idle : null);
    return null;
  }

  private activity(): void {
    if (this._warningLeftMs() !== null) return;
    this.touch(false);
  }

  private touch(force: boolean): void {
    const now = Date.now();
    this.lastActivity = now;
    if (force || now - this.lastPosted >= ACTIVITY_POST_MS) {
      this.lastPosted = now;
      this.tokenStore.post({ type: 'activity', at: now });
    }
    this.keepAlive(now);
  }

  private keepAlive(now: number): void {
    if (this.keepingAlive || !this.tokenStore.isAuthenticated()) return;
    if (now - this.tokenStore.receivedAt < KEEP_ALIVE_AFTER_MS) return;
    this.keepingAlive = true;
    this.refreshCoordinator.refresh(this.tokenStore.accessToken()).subscribe({
      // A definitive failure already cleared the session; the next request or navigation goes to /login.
      error: () => (this.keepingAlive = false),
      complete: () => (this.keepingAlive = false),
    });
  }
}
