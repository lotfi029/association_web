import { HttpBackend, HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, defer, finalize, firstValueFrom, shareReplay, throwError } from 'rxjs';
import { signInMayBeCopied } from './copied-sign-in';
import { TokenStore, subjectOf } from './token-store';
import type { AuthTokens } from './auth-tokens.model';

const LOCK_NAME = 'ams.auth.refresh';
export const LEASE_KEY = 'ams.auth.refresh.lease';
export const LEASE_MS = 10_000;
/** CW-3: the wait between writing the lease and reading it back — long enough for a racing tab's write to land. */
export const LEASE_SETTLE_MS = 50;
/** How often a tab without `navigator.locks` checks whether the lease holder finished. */
export const LEASE_POLL_MS = 200;
/** C-1 (CR-WEB-FU-1b): after a non-definitive refresh failure, no refresh for `Retry-After` (capped) or this long. */
export const REFRESH_COOLDOWN_MS = 10_000;
const MAX_COOLDOWN_MS = 120_000;
/** Client-side code (no API code fits): «تعذّر تجديد الجلسة مؤقتًا — حاول مرة أخرى بعد لحظات» in `ar.json`. */
export const REFRESH_UNAVAILABLE_CODE = 'Auth.RefreshUnavailable';

/** The session is over: no session in this tab, or it was ended while the refresh ran. */
export class SignedOutError extends Error {}

/**
 * CR-WEB-FU (CW-2): only a definitive answer ends the session - 400/401 from `/api/auth/refresh`
 * (`Auth.InvalidRefreshToken`, `Auth.SessionExpired`, `Auth.AccountLocked`, `Auth.AccessRevoked`, `Auth.EmployeeInactive`)
 * or a session that is already gone. A network drop (status 0), a 429 or a 5xx says nothing about the cookie: the
 * session stays, and the next request tries the refresh again.
 */
export function isDefinitiveRefreshFailure(error: unknown): boolean {
  if (error instanceof SignedOutError) return true;
  return error instanceof HttpErrorResponse && (error.status === 400 || error.status === 401);
}

/** The API's code when the session's one-work-day end has passed (SEC-3). */
export const SESSION_EXPIRED_CODE = 'Auth.SessionExpired';

export function isSessionExpiredFailure(error: unknown): boolean {
  if (!(error instanceof HttpErrorResponse)) return false;
  const body = error.error as { title?: unknown; code?: unknown } | null;
  return body?.title === SESSION_EXPIRED_CODE || body?.code === SESSION_EXPIRED_CODE;
}

interface Lease {
  readonly tabId: string;
  readonly until: number;
}

/**
 * Single-flight refresh (SEC-3). The refresh token is an HttpOnly cookie (`ams_rt`, Path `/api/auth`) the page never
 * sees; `/api/auth/refresh` takes no body and answers a new access token while rotating the cookie. Presenting an
 * already-rotated cookie is read by the API as theft and ends the whole session, so two refreshes must never race:
 *
 * - In one tab, `refresh()` returns the *same* shared Observable to every caller while a refresh is in flight.
 * - Across tabs the rotation runs under one lock: `navigator.locks` (`ams.auth.refresh`), else a localStorage lease
 *   (`ams.auth.refresh.lease`, `{ tabId, until }`, 10 s; read back after 50 ms - CW-3). The lease holds no token.
 * - Inside the lock: if this tab already holds a newer, unexpired access token than the one that failed (another tab
 *   rotated and posted it on `ams.auth`), that one is used and `/refresh` is never called.
 * - A refresh that finishes after a sign-out never brings the session back (WEB-6, `TokenStore.generation`), and one
 *   that answers for a different employee (the cookie was replaced by a sign-in in another tab) freezes this tab (C-2).
 *
 * Uses `HttpBackend` directly, bypassing every interceptor: the refresh call must never recurse into its own 401
 * handling and never carries an `Authorization` header (the cookie authenticates it).
 */
@Injectable({ providedIn: 'root' })
export class RefreshCoordinator {
  private readonly tokenStore = inject(TokenStore);
  private readonly http = new HttpClient(inject(HttpBackend));
  private readonly tabId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

  private inFlight$: Observable<AuthTokens> | null = null;
  private cooldownUntil = 0;
  private cooldownStatus = 0;

  /** C-1: a refresh failed for a non-definitive reason (0 / 429 / 5xx) less than the cooldown ago. */
  inCooldown(): boolean {
    return Date.now() < this.cooldownUntil;
  }

  /**
   * C-1: the one error every request gets while the session can't be renewed - the request that hit the failed refresh
   * and every request inside the cooldown. Status = the refresh's own (0 / 429 / 5xx), never 400/401, so it is never a
   * sign-out signal.
   */
  unavailableError(): HttpErrorResponse {
    const status = this.cooldownStatus;
    return new HttpErrorResponse({
      status,
      url: '/api/auth/refresh',
      error: { title: REFRESH_UNAVAILABLE_CODE, status, detail: 'تعذّر تجديد الجلسة مؤقتًا — حاول مرة أخرى بعد لحظات' },
    });
  }

  /**
   * Start-up (the app initializer): a reload or a new tab has no access token in memory - ask the cookie for one. Any
   * failure just leaves the tab signed out (the guard sends it to /login). Never throws. A cookie that Safari copied to the
   * home screen of an iPhone is not asked (`copied-sign-in.ts`).
   */
  async restore(): Promise<void> {
    if (this.tokenStore.isAuthenticated() || signInMayBeCopied()) return;
    try {
      await firstValueFrom(this.refresh(null, { restoring: true }));
    } catch {
      // no cookie, an expired session or no network: signed out
    }
  }

  /**
   * `failedAccessToken`: the bearer the 401'd request carried - if this tab already holds a different, live one, it is
   * used. `restoring`: there is no session in memory yet (start-up), so the refresh runs anyway.
   */
  refresh(failedAccessToken?: string | null, options: { restoring?: boolean } = {}): Observable<AuthTokens> {
    if (this.inFlight$) {
      return this.inFlight$;
    }
    // C-1: inside the cooldown no /refresh is sent - the caller fails at once.
    if (this.inCooldown()) {
      return throwError(() => this.unavailableError());
    }
    if (!options.restoring && !this.tokenStore.isAuthenticated()) {
      return throwError(() => new SignedOutError('No session.'));
    }

    const shared$ = defer(() => this.exclusive(() => this.rotate(failedAccessToken ?? null))).pipe(
      finalize(() => {
        // Cleared whether the refresh succeeded or failed, so the *next* genuine expiry
        // starts a fresh single-flight round rather than replaying this settled one forever.
        this.inFlight$ = null;
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );

    this.inFlight$ = shared$;
    return shared$;
  }

  /** Runs under the cross-tab lock. */
  private async rotate(failedAccessToken: string | null): Promise<AuthTokens> {
    const current = this.tokenStore.tokens();
    if (current && failedAccessToken !== null && current.accessToken !== failedAccessToken && !this.tokenStore.isAccessTokenExpired()) {
      // Another tab (or an earlier round) already rotated: retry with its token, never present a rotated cookie.
      return current;
    }
    if (current && failedAccessToken === null && this.tokenStore.receivedAt > 0 && !this.tokenStore.isAccessTokenExpired(60_000)) {
      // A restore or keep-alive that waited for the lock while another tab rotated.
      return current;
    }

    const generation = this.tokenStore.generation;
    const before = current ? subjectOf(current) : null;
    try {
      const tokens = await firstValueFrom(
        this.http.post<AuthTokens>('/api/auth/refresh', null, {
          headers: { 'Accept-Language': 'ar' },
          withCredentials: true,
        }),
      );
      if (this.tokenStore.generation !== generation) {
        // WEB-6: signed out while the call was in flight - don't resurrect the session.
        throw new SignedOutError('Signed out during refresh.');
      }
      if (before !== null && subjectOf(tokens) !== before) {
        // C-2: the cookie now belongs to another employee (a sign-in in another tab).
        this.tokenStore.markChangedElsewhere();
        throw new SignedOutError('Another employee signed in.');
      }
      this.tokenStore.set(tokens);
      return tokens;
    } catch (error: unknown) {
      if (error instanceof SignedOutError) throw error;
      // CW-2: status 0 / 429 / 5xx - keep the session; the caller's request fails with its own error.
      if (!isDefinitiveRefreshFailure(error)) {
        this.startCooldown(error);
        throw error;
      }
      // Auth.InvalidRefreshToken / Auth.SessionExpired / Auth.AccountLocked / ... - none recoverable client-side.
      // This tab only: the other tabs reach the same answer on their own next refresh.
      if (this.tokenStore.generation === generation) this.tokenStore.clear();
      throw error;
    }
  }

  private startCooldown(error: unknown): void {
    const http = error instanceof HttpErrorResponse ? error : null;
    this.cooldownStatus = http?.status ?? 0;
    this.cooldownUntil = Date.now() + cooldownMs(http?.headers?.get('Retry-After') ?? null);
  }

  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const locks = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: LockManager }).locks : undefined;
    if (locks?.request) return locks.request(LOCK_NAME, { mode: 'exclusive' }, () => work()) as Promise<T>;
    return this.withLease(work);
  }

  /** C-1: the fallback when `navigator.locks` is missing (no secure context). Waits for the holder's lease to end. */
  private async withLease<T>(work: () => Promise<T>): Promise<T> {
    const until = Date.now() + LEASE_MS;
    while (!(await this.takeLease())) {
      if (Date.now() >= until) return work(); // the holder died: its lease is about to run out anyway
      await delay(LEASE_POLL_MS);
    }
    try {
      return await work();
    } finally {
      this.releaseLease();
    }
  }

  /**
   * CW-3: two tabs can both read "no lease" and both write; reading back at once, each sees its own id. So the read-back
   * waits `LEASE_SETTLE_MS`: by then the last writer's id is in storage and only that tab holds.
   */
  private async takeLease(): Promise<boolean> {
    try {
      const held = readLease();
      if (held && held.until > Date.now() && held.tabId !== this.tabId) return false;
      localStorage.setItem(LEASE_KEY, JSON.stringify({ tabId: this.tabId, until: Date.now() + LEASE_MS } satisfies Lease));
    } catch {
      return true; // storage disabled: this tab is alone anyway
    }
    await delay(LEASE_SETTLE_MS);
    try {
      return readLease()?.tabId === this.tabId;
    } catch {
      return true;
    }
  }

  private releaseLease(): void {
    try {
      if (readLease()?.tabId === this.tabId) localStorage.removeItem(LEASE_KEY);
    } catch {
      // storage disabled
    }
  }
}

/** `Retry-After` as seconds or an HTTP date, capped at 2 minutes; none (the API sends none today) → 10 s. Cross-origin
 * the header is readable only once the API exposes it (`WithExposedHeaders`). */
export function cooldownMs(retryAfter: string | null): number {
  if (retryAfter) {
    const seconds = Number(retryAfter);
    const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now();
    if (Number.isFinite(ms) && ms > 0) return Math.min(ms, MAX_COOLDOWN_MS);
  }
  return REFRESH_COOLDOWN_MS;
}

function readLease(): Lease | null {
  const raw = localStorage.getItem(LEASE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Lease;
  } catch {
    return null;
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
