import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { catchError, of, tap } from 'rxjs';
import { TokenStore } from './token-store';
import type { AuthTokens } from './auth-tokens.model';

interface LoginRequest {
  readonly userNameOrEmail: string;
  readonly password: string;
}

/**
 * Thin wrappers over the four `/api/auth/*` routes (`AuthEndpoints.cs`) — there is no
 * `/api/auth/logout`; sign-out is `POST /api/auth/revoke` (G5's note).
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly tokenStore = inject(TokenStore);

  /** M0.1-1: set only when `login()` returns `mustChangePassword: true`, so the change-password
   * page can silently re-login with the new password afterward instead of bouncing through a
   * doomed first request on the old (about-to-be-revoked) tokens. In memory only — never
   * `localStorage` — so reloading `/change-password` loses it on purpose; `consumePendingUserNameOrEmail()`
   * returning `null` is exactly that "the page was reloaded" signal for the change-password flow. */
  private pendingUserNameOrEmail: string | null = null;

  login(userNameOrEmail: string, password: string) {
    const body: LoginRequest = { userNameOrEmail, password };
    return this.http.post<AuthTokens>('/api/auth/login', body).pipe(
      tap((tokens) => {
        this.tokenStore.set(tokens);
        this.pendingUserNameOrEmail = tokens.mustChangePassword ? userNameOrEmail : null;
      }),
    );
  }

  changePassword(currentPassword: string, newPassword: string) {
    return this.http.post<void>('/api/auth/change-password', { currentPassword, newPassword });
  }

  /** Consumes (clears) and returns the username `login()` remembered when it returned
   * `mustChangePassword: true`. `null` means there is nothing to consume — either this session
   * never had a pending change-password, or the page holding it was reloaded. */
  consumePendingUserNameOrEmail(): string | null {
    const value = this.pendingUserNameOrEmail;
    this.pendingUserNameOrEmail = null;
    return value;
  }

  /** Drops all local session state without calling the server — used when the server has already
   * revoked it for us (`ChangePasswordHandler` bumps the security stamp and revokes every refresh
   * token on a successful change), so a `revoke()` call would just 401/400 against an already-dead
   * refresh token for no benefit. */
  discardSession(): void {
    this.tokenStore.clear();
    this.pendingUserNameOrEmail = null;
  }

  /** Revokes the current refresh token server-side, then clears local state regardless of
   * whether the server call succeeds — a network failure on sign-out should not trap the user
   * in a "still logged in" client state they can't get out of. */
  revoke() {
    const refreshToken = this.tokenStore.refreshToken();
    const request = refreshToken
      ? this.http.post<void>('/api/auth/revoke', { refreshToken }).pipe(catchError(() => of(void 0)))
      : of(void 0);
    return request.pipe(tap(() => this.discardSession()));
  }
}
