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

  login(userNameOrEmail: string, password: string) {
    const body: LoginRequest = { userNameOrEmail, password };
    return this.http.post<AuthTokens>('/api/auth/login', body).pipe(tap((tokens) => this.tokenStore.set(tokens)));
  }

  changePassword(currentPassword: string, newPassword: string) {
    return this.http.post<void>('/api/auth/change-password', { currentPassword, newPassword });
  }

  /** Revokes the current refresh token server-side, then clears local state regardless of
   * whether the server call succeeds — a network failure on sign-out should not trap the user
   * in a "still logged in" client state they can't get out of. */
  revoke() {
    const refreshToken = this.tokenStore.refreshToken();
    const request = refreshToken
      ? this.http.post<void>('/api/auth/revoke', { refreshToken }).pipe(catchError(() => of(void 0)))
      : of(void 0);
    return request.pipe(tap(() => this.tokenStore.clear()));
  }
}
