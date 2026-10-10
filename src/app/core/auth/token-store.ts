import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { decodeAccessToken } from '@core/permissions/jwt';
import type { AuthTokens } from './auth-tokens.model';

export const TOKENS_STORAGE_KEY = 'ams.auth.tokens';

/**
 * Holds the current token pair as a signal, persisted to `localStorage` so a page reload doesn't
 * force a fresh login. Deliberately dumb — it stores and reads, nothing else. Refresh
 * coordination and the single-flight guarantee live in `RefreshCoordinator`, not here.
 *
 * CR-WEB (WEB-1): every tab shares the one stored pair. A tab hears another tab's rotation (or sign-out) through the
 * `storage` event and adopts it at once, so it never sends a refresh token another tab has already rotated — the API
 * reads that as theft and revokes every session (`RefreshToken.cs`).
 *
 * WEB-5: when another tab signs out, or signs in as a different employee, this tab reloads — every root store and cache
 * in memory belongs to the previous user, and a reload is the one reset that misses nothing (the guard then sends a
 * signed-out tab to /login). A rotation of the same employee's pair never reloads.
 */
@Injectable({ providedIn: 'root' })
export class TokenStore {
  private readonly _tokens = signal<AuthTokens | null>(readFromStorage());
  readonly tokens = this._tokens.asReadonly();

  readonly accessToken = computed(() => this._tokens()?.accessToken ?? null);
  readonly refreshToken = computed(() => this._tokens()?.refreshToken ?? null);
  readonly mustChangePassword = computed(() => this._tokens()?.mustChangePassword ?? false);
  readonly isAuthenticated = computed(() => this._tokens() !== null);

  constructor() {
    if (typeof window === 'undefined') return;
    const onStorage = (event: StorageEvent) => {
      // `key === null` is a `localStorage.clear()` in another tab.
      if (event.key !== TOKENS_STORAGE_KEY && event.key !== null) return;
      const before = this._tokens();
      const after = readFromStorage();
      this._tokens.set(after);
      if (before && (!after || subjectOf(before) !== subjectOf(after))) this.sessionChanged();
    };
    window.addEventListener('storage', onStorage);
    inject(DestroyRef).onDestroy(() => window.removeEventListener('storage', onStorage));
  }

  /** Another tab ended this session or started another user's. Overridable in specs. */
  protected sessionChanged(): void {
    window.location.reload();
  }

  set(tokens: AuthTokens): void {
    this._tokens.set(tokens);
    writeToStorage(tokens);
  }

  clear(): void {
    this._tokens.set(null);
    writeToStorage(null);
  }

  /** Re-reads the shared pair (another tab may have rotated it since this tab last looked) and returns it. */
  reloadFromStorage(): AuthTokens | null {
    const tokens = readFromStorage();
    this._tokens.set(tokens);
    return tokens;
  }

  /** Trusts `accessTokenExpiresAt` rather than assuming a flat 15 minutes — `JwtProvider.cs`
   * clamps expiry shorter when a time-limited permission override expires sooner (G3's note). */
  isAccessTokenExpired(): boolean {
    const tokens = this._tokens();
    if (!tokens) return true;
    return Date.now() >= new Date(tokens.accessTokenExpiresAt).getTime();
  }

  /** WEB-8: a refresh token past `refreshTokenExpiresAt` can never be rotated — the session is over. */
  isRefreshTokenExpired(): boolean {
    const tokens = this._tokens();
    if (!tokens) return true;
    const at = new Date(tokens.refreshTokenExpiresAt).getTime();
    return Number.isFinite(at) && Date.now() >= at;
  }
}

function subjectOf(tokens: AuthTokens): string {
  return decodeAccessToken(tokens.accessToken)?.sub ?? '';
}

function readFromStorage(): AuthTokens | null {
  try {
    const raw = localStorage.getItem(TOKENS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AuthTokens) : null;
  } catch {
    return null;
  }
}

function writeToStorage(tokens: AuthTokens | null): void {
  try {
    if (tokens) {
      localStorage.setItem(TOKENS_STORAGE_KEY, JSON.stringify(tokens));
    } else {
      localStorage.removeItem(TOKENS_STORAGE_KEY);
    }
  } catch {
    // Private browsing / storage disabled — the session still works for this tab's lifetime,
    // it just won't survive a reload. Not fatal, so not surfaced as an error.
  }
}
