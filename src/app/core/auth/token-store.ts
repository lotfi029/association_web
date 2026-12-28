import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { decodeAccessToken } from '@core/permissions/jwt';
import type { AuthTokens } from './auth-tokens.model';

/** The pre-SEC-3 key that held both tokens. Deleted on start-up and never written again. */
export const LEGACY_TOKENS_STORAGE_KEY = 'ams.auth.tokens';
/** SEC-3: the one channel the tabs of this browser use to share the session (no token is ever in storage). */
export const AUTH_CHANNEL = 'ams.auth';

/** What travels on `ams.auth`. `activity` is the idle clock's (`IdleService`). */
export type AuthMessage =
  | { readonly type: 'tokens'; readonly tokens: AuthTokens }
  | { readonly type: 'signed-out' }
  | { readonly type: 'activity'; readonly at: number };

/** C-2: thrown locally for every /api request once another tab ended this session or started another user's. */
export class SessionChangedError extends Error {
  constructor() {
    super('session-changed');
  }
}

/**
 * Holds the current access token as a signal, **in memory only** (SEC-3). A reload or a new tab gets a fresh access token
 * from the HttpOnly refresh cookie (`RefreshCoordinator.restore()`, run by the app initializer). Deliberately dumb: it
 * stores and reads; refresh coordination lives in `RefreshCoordinator`.
 *
 * Tabs share the session through the `ams.auth` BroadcastChannel:
 * - every `set` (sign-in, a rotation) is posted, and a tab of the SAME employee adopts it - so it never refreshes for
 *   nothing;
 * - an explicit sign-out (`clear({ broadcast: true })`) is posted.
 *
 * WEB-5 / C-2: when another tab signs out, or signs in as a different employee, this tab freezes: `changedElsewhere`
 * turns true, nothing more is adopted, `set`/`clear` do nothing, and the interceptor refuses every /api request with
 * `SessionChangedError`. The root `app-session-changed-notice` explains it; its «حسنًا» (`location.reload()`) is the only
 * way out - every root store in memory belongs to the previous user. A tab with no session (on /login) adopts a sign-in
 * from another tab and never freezes.
 */
@Injectable({ providedIn: 'root' })
export class TokenStore {
  private readonly _tokens = signal<AuthTokens | null>(null);
  readonly tokens = this._tokens.asReadonly();

  readonly accessToken = computed(() => this._tokens()?.accessToken ?? null);
  readonly mustChangePassword = computed(() => this._tokens()?.mustChangePassword ?? false);
  readonly isAuthenticated = computed(() => this._tokens() !== null);

  private readonly _changedElsewhere = signal(false);
  /** C-2: another tab signed out or signed in as someone else - this tab is frozen until it reloads. */
  readonly changedElsewhere = this._changedElsewhere.asReadonly();

  /** `Date.now()` of the last pair this tab took (its own rotation or another tab's) - the idle keep-alive reads it. */
  private _receivedAt = 0;
  /** Bumped by every `clear`, so a refresh that finishes after a sign-out never brings the session back (WEB-6). */
  private _generation = 0;
  private _endedHere = false;

  private readonly channel: BroadcastChannel | null =
    typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(AUTH_CHANNEL);
  private readonly listeners = new Set<(message: AuthMessage) => void>();

  constructor() {
    removeLegacyStorage();
    if (!this.channel) return;
    const onMessage = (event: MessageEvent<AuthMessage>) => this.receive(event.data);
    this.channel.addEventListener('message', onMessage);
    inject(DestroyRef).onDestroy(() => {
      this.channel?.removeEventListener('message', onMessage);
      this.channel?.close();
    });
  }

  get receivedAt(): number {
    return this._receivedAt;
  }

  get generation(): number {
    return this._generation;
  }

  set(tokens: AuthTokens): void {
    if (this._changedElsewhere()) return;
    this.take(tokens);
    this.post({ type: 'tokens', tokens });
  }

  /** `broadcast`: an explicit sign-out the other tabs must follow. A failed refresh clears this tab only - the other
   * tabs reach the same answer on their own next refresh. */
  clear(options: { broadcast?: boolean } = {}): void {
    if (this._changedElsewhere()) return;
    const had = this._tokens() !== null;
    this._tokens.set(null);
    this._endedHere = false;
    this._generation++;
    if (had && options.broadcast) this.post({ type: 'signed-out' });
  }

  /** A refresh answered for another employee (the cookie was replaced by a sign-in in another tab). */
  markChangedElsewhere(): void {
    this._changedElsewhere.set(true);
  }

  /**
   * The user ended their own session from this tab (a reset of their own password), and what it answered must stay on
   * screen: the tokens stay so that the page does not change, but no request leaves the tab, a refresh or a 401 still on its
   * way does nothing (the interceptor, WEB-6), and no other tab is followed. `clear` ends it, on the way to /login.
   */
  endHere(): void {
    this._endedHere = true;
    this._generation++;
  }

  get endedHere(): boolean {
    return this._endedHere;
  }

  /** Posts a message to the other tabs (never back to this one). */
  post(message: AuthMessage): void {
    try {
      this.channel?.postMessage(message);
    } catch {
      // a closed channel (the tab is going away) - nothing to tell
    }
  }

  /** Other parts of the session (`IdleService`) hear the channel through here. */
  listen(listener: (message: AuthMessage) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Trusts `accessTokenExpiresAt` rather than assuming a flat 15 minutes - `JwtProvider.cs` clamps expiry shorter when a
   * time-limited permission override expires sooner (G3's note). */
  isAccessTokenExpired(withinMs = 0): boolean {
    const tokens = this._tokens();
    if (!tokens) return true;
    return Date.now() + withinMs >= new Date(tokens.accessTokenExpiresAt).getTime();
  }

  /** The session's one-work-day end has passed: no refresh can extend it. */
  isSessionExpired(): boolean {
    const tokens = this._tokens();
    if (!tokens) return true;
    const at = new Date(tokens.sessionExpiresAt).getTime();
    return Number.isFinite(at) && Date.now() >= at;
  }

  private take(tokens: AuthTokens): void {
    this._tokens.set(tokens);
    this._receivedAt = Date.now();
  }

  private receive(message: AuthMessage): void {
    for (const listener of this.listeners) listener(message);
    if (this._changedElsewhere() || this._endedHere) return; // frozen: nothing more is adopted
    const before = this._tokens();
    if (message.type === 'signed-out') {
      if (before) this._changedElsewhere.set(true);
      return;
    }
    if (message.type !== 'tokens') return;
    if (before && subjectOf(before) !== subjectOf(message.tokens)) {
      this._changedElsewhere.set(true); // C-2: never adopted
      return;
    }
    this.take(message.tokens);
  }
}

export function subjectOf(tokens: AuthTokens): string {
  return decodeAccessToken(tokens.accessToken)?.sub ?? '';
}

function removeLegacyStorage(): void {
  try {
    localStorage.removeItem(LEGACY_TOKENS_STORAGE_KEY);
  } catch {
    // storage disabled - nothing to remove
  }
}
