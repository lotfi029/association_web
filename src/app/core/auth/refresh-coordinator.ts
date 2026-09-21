import { HttpBackend, HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, finalize, shareReplay, tap, throwError } from 'rxjs';
import { TokenStore } from './token-store';
import type { AuthTokens } from './auth-tokens.model';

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
 * Uses `HttpBackend` directly, bypassing every registered interceptor (including the auth
 * interceptor itself) — the refresh call must never recurse into its own 401 handling, and must
 * never carry a stale `Authorization` header (the refresh token in the body is what authenticates
 * it, not a bearer token).
 */
@Injectable({ providedIn: 'root' })
export class RefreshCoordinator {
  private readonly tokenStore = inject(TokenStore);
  private readonly http = new HttpClient(inject(HttpBackend));

  private inFlight$: Observable<AuthTokens> | null = null;

  refresh(): Observable<AuthTokens> {
    if (this.inFlight$) {
      return this.inFlight$;
    }

    const refreshToken = this.tokenStore.refreshToken();
    if (!refreshToken) {
      this.tokenStore.clear();
      return throwError(() => new Error('No refresh token available.'));
    }

    const shared$ = this.http
      .post<AuthTokens>(
        '/api/auth/refresh',
        { refreshToken },
        { headers: { 'Accept-Language': 'ar', 'Content-Type': 'application/json' } },
      )
      .pipe(
        tap((tokens) => this.tokenStore.set(tokens)),
        catchError((error: unknown) => {
          // Auth.InvalidRefreshToken / Auth.AccountLocked / Auth.AccessRevoked /
          // Auth.EmployeeInactive all land here — none of them are recoverable client-side.
          this.tokenStore.clear();
          return throwError(() => error);
        }),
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
}
