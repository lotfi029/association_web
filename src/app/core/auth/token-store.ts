import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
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
      if (event.key === TOKENS_STORAGE_KEY || event.key === null) this._tokens.set(readFromStorage());
    };
    window.addEventListener('storage', onStorage);
    inject(DestroyRef).onDestroy(() => window.removeEventListener('storage', onStorage));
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
