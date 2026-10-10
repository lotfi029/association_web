import { HttpBackend, HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, defer, finalize, firstValueFrom, shareReplay, throwError } from 'rxjs';
import { TOKENS_STORAGE_KEY, TokenStore } from './token-store';
import type { AuthTokens } from './auth-tokens.model';

const LOCK_NAME = 'ams.auth.refresh';
export const LEASE_KEY = 'ams.auth.refresh.lease';
export const LEASE_MS = 10_000;
/** CW-3: the wait between writing the lease and reading it back — long enough for a racing tab's write to land. */
export const LEASE_SETTLE_MS = 50;
/** C-1 (CR-WEB-FU-1b): after a non-definitive refresh failure, no refresh for `Retry-After` (capped) or this long. */
export const REFRESH_COOLDOWN_MS = 10_000;
const MAX_COOLDOWN_MS = 120_000;
/** Client-side code (no API code fits): «تعذّر تجديد الجلسة مؤقتًا — حاول مرة أخرى بعد لحظات» in `ar.json`. */
export const REFRESH_UNAVAILABLE_CODE = 'Auth.RefreshUnavailable';

/** The session is over: no pair in storage, or it was cleared while the refresh ran. */
export class SignedOutError extends Error {}

/**
 * CR-WEB-FU (CW-2): only a definitive answer ends the session — 400/401 from `/api/auth/refresh`
 * (`Auth.InvalidRefreshToken`, `Auth.AccountLocked`, `Auth.AccessRevoked`, `Auth.EmployeeInactive`) or a pair that is
 * already gone. A network drop (status 0), a 429 from the shared 10/min/IP auth bucket or a 5xx says nothing about the
 * token: the tokens stay, and the next request tries the refresh again.
 */
export function isDefinitiveRefreshFailure(error: unknown): boolean {
  if (error instanceof SignedOutError) return true;
  return error instanceof HttpErrorResponse && (error.status === 400 || error.status === 401);
}

interface Lease {
  readonly tabId: string;
  readonly until: number;
}

/**
 * Single-flight refresh — the most important thing in this session (G3). Read
 * `RefreshToken.cs:88-105` before changing anything here: presenting an already-revoked refresh
 * token is read as theft and revokes *every* live token for the employee. Three requests 401ing
 * at once and each firing its own `/api/auth/refresh` means the first rotates the token and the
 * other two present a now-dead one — which is exactly the reuse case, and signs the user out of
 * every session, not just this tab.
 *
 * `refresh()` returns the *same* shared Observable to every caller while a refresh is in flight
 * (`shareReplay` over one real HTTP call), so N concurrent 401s produce exactly one
 * `/api/auth/refresh` request and all N retries share its result.
 *
 * CR-WEB (WEB-1, WEB-6) — the same guarantee across tabs:
 * - The rotation runs under one cross-tab lock: `navigator.locks` (`ams.auth.refresh`) where the browser has it, else a
 *   localStorage lease (`ams.auth.refresh.lease`, `{ tabId, until }`, 10 s; written, 50 ms later read back — CW-3; a tab without it
 *   waits up to 10 s for the `storage` event on `ams.auth.tokens`). The new pair is written to storage before the lock
 *   or lease is released.
 * - Inside the lock the stored pair is re-read first: if another tab already rotated the token (or this tab's failed
 *   request carried an access token that has since been replaced), that pair is used and `/refresh` is never called.
 * - The rotated pair is saved only if storage still holds the refresh token that was sent — a refresh that finishes
 *   after a sign-out never brings the session back (WEB-6).
 *
 * The API's own grace window (AUTH-3) is still needed: a tab killed mid-refresh, two browsers, clock skew.
 *
 * Uses `HttpBackend` directly, bypassing every registered interceptor (including the auth
 * interceptor itself) — the refresh call must never recurse into its own 401 handling, and must
 * never carry a stale `Authorization` header (the refresh token in the body is what authenticates
 * it, not a bearer token).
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
   * C-1: the one error every request gets while the session can't be renewed — the request that hit the failed refresh
   * and every request inside the cooldown. Status = the refresh's own (0 / 429 / 5xx), never 400/401, so it is never a
   * sign-out signal.
   */
  unavailableError(): HttpErrorResponse {
    const status = this.cooldownStatus;
    return new HttpErrorResponse({
      status,
      statusText: 'Refresh unavailable',
      url: '/api/auth/refresh',
      error: { title: REFRESH_UNAVAILABLE_CODE, status, detail: 'تعذّر تجديد الجلسة مؤقتًا — حاول مرة أخرى بعد لحظات' },
    });
  }

  /** `failedAccessToken`: the bearer the 401'd request carried — if storage already holds a different one, it is used. */
  refresh(failedAccessToken?: string | null): Observable<AuthTokens> {
    if (this.inFlight$) {
      return this.inFlight$;
    }
    // C-1: inside the cooldown no /refresh is sent — the caller fails at once.
    if (this.inCooldown()) {
      return throwError(() => this.unavailableError());
    }

    if (!this.tokenStore.refreshToken() && !this.tokenStore.reloadFromStorage()) {
      this.tokenStore.clear();
      return throwError(() => new SignedOutError('No refresh token available.'));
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
    const current = this.tokenStore.reloadFromStorage();
    if (!current) throw new SignedOutError('Signed out.');
    if (failedAccessToken && current.accessToken !== failedAccessToken && !this.tokenStore.isAccessTokenExpired()) {
      // Another tab (or an earlier round) already rotated the pair: retry with it, never re-present a rotated token.
      return current;
    }

    const sent = current.refreshToken;
    try {
      const tokens = await firstValueFrom(
        this.http.post<AuthTokens>(
          '/api/auth/refresh',
          { refreshToken: sent },
          { headers: { 'Accept-Language': 'ar', 'Content-Type': 'application/json' } },
        ),
      );
      const now = this.tokenStore.reloadFromStorage();
      if (now?.refreshToken !== sent) {
        // WEB-6: signed out (or signed in again) while the call was in flight — don't resurrect the old session.
        if (now) return now;
        throw new SignedOutError('Signed out during refresh.');
      }
      this.tokenStore.set(tokens);
      return tokens;
    } catch (error: unknown) {
      if (error instanceof SignedOutError) throw error;
      // Another tab may have rotated meanwhile: its pair is good whatever this call's answer was.
      const now = this.tokenStore.reloadFromStorage();
      if (now && now.refreshToken !== sent) return now;
      // CW-2: status 0 / 429 / 5xx — keep the tokens; the caller's request fails with its own error. The lock or lease
      // is released when this throws.
      if (!isDefinitiveRefreshFailure(error)) {
        this.startCooldown(error);
        throw error;
      }
      // Auth.InvalidRefreshToken / Auth.AccountLocked / Auth.AccessRevoked / Auth.EmployeeInactive — none recoverable
      // client-side. Cleared only if storage still holds the token that failed.
      this.tokenStore.clear();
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

  /** C-1: the fallback when `navigator.locks` is missing (no secure context). */
  private async withLease<T>(work: () => Promise<T>): Promise<T> {
    if (!(await this.takeLease())) {
      await waitForTokensChange(LEASE_MS);
      // The holder rotated (rotate() re-reads storage and uses that pair) or its lease ran out (take it now).
      if (!(await this.takeLease())) return work();
    }
    try {
      return await work();
    } finally {
      this.releaseLease();
    }
  }

  /**
   * CW-3: two tabs can both read "no lease" and both write; reading back at once, each sees its own id. So the read-back
   * waits `LEASE_SETTLE_MS`: by then the last writer's id is in storage and only that tab holds. AUTH-3 (the API's grace
   * window) covers what is left.
   */
  private async takeLease(): Promise<boolean> {
    try {
      const held = readLease();
      if (held && held.until > Date.now() && held.tabId !== this.tabId) return false;
      localStorage.setItem(LEASE_KEY, JSON.stringify({ tabId: this.tabId, until: Date.now() + LEASE_MS } satisfies Lease));
    } catch {
      return true; // storage disabled: this tab is alone anyway
    }
    await new Promise((resolve) => setTimeout(resolve, LEASE_SETTLE_MS));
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

/** Resolves on the next `storage` event for the token pair, or after `ms`. */
function waitForTokensChange(ms: number): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') return resolve();
    const done = () => {
      window.removeEventListener('storage', onStorage);
      clearTimeout(timer);
      resolve();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === TOKENS_STORAGE_KEY || event.key === null) done();
    };
    const timer = setTimeout(done, ms);
    window.addEventListener('storage', onStorage);
  });
}
