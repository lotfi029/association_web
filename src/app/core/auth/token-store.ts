import { Injectable, computed, signal } from '@angular/core';
import type { AuthTokens } from './auth-tokens.model';

const STORAGE_KEY = 'ams.auth.tokens';

/**
 * Holds the current token pair as a signal, persisted to `localStorage` so a page reload doesn't
 * force a fresh login. Deliberately dumb — it stores and reads, nothing else. Refresh
 * coordination and the single-flight guarantee live in `RefreshCoordinator`, not here.
 */
@Injectable({ providedIn: 'root' })
export class TokenStore {
  private readonly _tokens = signal<AuthTokens | null>(readFromStorage());
  readonly tokens = this._tokens.asReadonly();

  readonly accessToken = computed(() => this._tokens()?.accessToken ?? null);
  readonly refreshToken = computed(() => this._tokens()?.refreshToken ?? null);
  readonly mustChangePassword = computed(() => this._tokens()?.mustChangePassword ?? false);
  readonly isAuthenticated = computed(() => this._tokens() !== null);

  set(tokens: AuthTokens): void {
    this._tokens.set(tokens);
    writeToStorage(tokens);
  }

  clear(): void {
    this._tokens.set(null);
    writeToStorage(null);
  }

  /** Trusts `accessTokenExpiresAt` rather than assuming a flat 15 minutes — `JwtProvider.cs`
   * clamps expiry shorter when a time-limited permission override expires sooner (G3's note). */
  isAccessTokenExpired(): boolean {
    const tokens = this._tokens();
    if (!tokens) return true;
    return Date.now() >= new Date(tokens.accessTokenExpiresAt).getTime();
  }
}

function readFromStorage(): AuthTokens | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AuthTokens) : null;
  } catch {
    return null;
  }
}

function writeToStorage(tokens: AuthTokens | null): void {
  try {
    if (tokens) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tokens));
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Private browsing / storage disabled — the session still works for this tab's lifetime,
    // it just won't survive a reload. Not fatal, so not surfaced as an error.
  }
}
