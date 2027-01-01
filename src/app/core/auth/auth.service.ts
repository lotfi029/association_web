import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { catchError, of, tap } from 'rxjs';
import { signInIsOwn } from './copied-sign-in';
import { TokenStore } from './token-store';
import type { AuthTokens } from './auth-tokens.model';

interface LoginRequest {
  readonly userNameOrEmail: string;
  readonly password: string;
}

/**
 * Thin wrappers over the `/api/auth/*` routes (`AuthEndpoints.cs`). SEC-3: login sets the HttpOnly refresh cookie
 * (`ams_rt`) and answers the access token only; sign-out is `POST /api/auth/logout`, which deletes the cookie and ends the
 * session's tokens. Both carry `withCredentials` so the cookie travels when the API is on another origin.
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
    return this.http.post<AuthTokens>('/api/auth/login', body, { withCredentials: true }).pipe(
      tap((tokens) => {
        signInIsOwn();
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

  /** Drops this tab's session state without calling the server - used when the server has already ended the session
   * (`ChangePasswordHandler` bumps the security stamp and revokes every refresh token on a successful change). The
   * other tabs learn it on their own next refresh. */
  discardSession(): void {
    this.tokenStore.clear();
    this.pendingUserNameOrEmail = null;
  }

  /** Ends the session server-side (the cookie is deleted), then clears local state whatever the server answered - a
   * network failure on sign-out must not trap the user in a "still logged in" state. Every other tab of this browser
   * follows (`signed-out` on `ams.auth`). */
  logout() {
    return this.http.post<void>('/api/auth/logout', null, { withCredentials: true }).pipe(
      catchError(() => of(void 0)),
      tap(() => {
        this.tokenStore.clear({ broadcast: true });
        this.pendingUserNameOrEmail = null;
      }),
    );
  }
}
