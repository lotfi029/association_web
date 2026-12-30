import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { switchMap, throwError, timer } from 'rxjs';
import { catchError, retry } from 'rxjs/operators';
import { RefreshCoordinator, isDefinitiveRefreshFailure, isSessionExpiredFailure } from '@core/auth/refresh-coordinator';
import { writeSignOutNotice } from '@core/auth/sign-out-notice';
import { SessionChangedError, TokenStore } from '@core/auth/token-store';
import type { ApiProblemDetails } from '@core/errors/api-error';
import { isApiProblemDetails } from '@core/errors/api-error';
import { SESSION_NEUTRAL } from './session-neutral';

const API_PREFIX = '/api/';
const AUTH_LOGIN = '/api/auth/login';
const AUTH_REFRESH = '/api/auth/refresh';
const AUTH_PREFIX = '/api/auth/';

/**
 * Attaches `Authorization`/`Accept-Language`, and implements the 401/503/429 matrix
 * `Api/Authentication/TokenSessionRevalidation.cs` was written to produce (G3):
 *
 * | Response | Meaning | This interceptor |
 * |---|---|---|
 * | 401, empty body | genuinely expired/invalid token | single-flight refresh (`RefreshCoordinator`, the HttpOnly cookie), retry once; sign out only on the refresh's own 400/401 (WEB-2, CW-2); `Auth.SessionExpired` leaves «انتهت جلسة العمل» on /login |
 * | 401, `detail === "must_change_password"` | `:86-89` | route to `/change-password`, no refresh, no sign-out |
 * | 401, `detail` ∈ stamp_mismatch/user_not_found/invalid_subject | `:48,70,77` | hard sign-out — refresh checks the same stamp, so it cannot help |
 * | 401 of a `SESSION_NEUTRAL` request | the page asked by itself | propagate as-is: no refresh, no sign-out |
 * | 503 | the security-stamp DB read itself threw | GET/HEAD: retry with backoff; other methods: propagate (WEB-3); never sign out |
 * | 429 | shared 10/min/IP auth bucket | propagate as-is; caller renders its own message |
 *
 * R1: classified on `problem.detail`, never on the `WWW-Authenticate` header — the API never
 * calls `WithExposedHeaders`, so that header is invisible to JS once this app is ever served
 * cross-origin (see README's deployment notes). `detail` carries the identical string and
 * survives CORS.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const tokenStore = inject(TokenStore);
  const refreshCoordinator = inject(RefreshCoordinator);
  const router = inject(Router);

  if (!req.url.startsWith(API_PREFIX)) {
    return next(req);
  }

  // C-2: another tab ended this session or started another user's — nothing leaves this tab until it reloads (the
  // root notice's «حسنًا»): no network call, no refresh, no redirect. The same once the user ended their own session here.
  if (tokenStore.changedElsewhere() || tokenStore.endedHere) {
    return throwError(() => new SessionChangedError());
  }

  const skipAuthHeader = req.url === AUTH_LOGIN || req.url === AUTH_REFRESH;
  const token = tokenStore.accessToken();

  // SEC-3: the refresh cookie (Path /api/auth) must travel on the auth routes when the API is on another origin.
  let request = req.clone({ setHeaders: { 'Accept-Language': 'ar' }, withCredentials: req.url.startsWith(AUTH_PREFIX) || req.withCredentials });
  if (token && !skipAuthHeader) {
    request = request.clone({ setHeaders: { Authorization: `Bearer ${token}` } });
  }

  // C-1: the session can't be renewed right now and this request would only 401 — fail at once, no network call.
  if (token && !skipAuthHeader && refreshCoordinator.inCooldown() && tokenStore.isAccessTokenExpired()) {
    return throwError(() => refreshCoordinator.unavailableError());
  }

  return next(request).pipe(
    // 503 — retry with backoff, capped, never treated as a sign-out signal. A non-503 error
    // passed to the delay selector re-throws immediately, so this never touches 401/429/etc.
    // WEB-3: GET/HEAD only — a proxy 503 after a write committed would otherwise send the write again (a duplicate
    // document BR-007 then makes permanent).
    retry({
      count: 3,
      delay: (error: unknown, retryCount: number) => {
        if (error instanceof HttpErrorResponse && error.status === 503 && (req.method === 'GET' || req.method === 'HEAD')) {
          return timer(500 * retryCount);
        }
        return throwError(() => error);
      },
    }),
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse)) {
        return throwError(() => error);
      }

      // Sent before the user ended their own session here: the page stays until they leave it. One the page sent by itself
      // (`SESSION_NEUTRAL`) neither renews the session nor ends it.
      if (error.status === 401 && !tokenStore.endedHere && !req.context.get(SESSION_NEUTRAL)) {
        const problem = isApiProblemDetails(error.error) ? (error.error as ApiProblemDetails) : null;
        const detail = problem?.detail;

        if (detail === 'must_change_password') {
          router.navigateByUrl('/change-password');
          return throwError(() => error);
        }

        if (detail === 'stamp_mismatch' || detail === 'user_not_found' || detail === 'invalid_subject') {
          tokenStore.clear();
          router.navigateByUrl('/login');
          return throwError(() => error);
        }

        if (skipAuthHeader) {
          // /login or /refresh itself 401'd — invalid credentials or a dead refresh token.
          // Nothing to refresh here; the caller (AuthService/RefreshCoordinator) handles it.
          return throwError(() => error);
        }

        // WEB-2: only the refresh's own failure signs the user out. The retried request's errors (a 409 on the save
        // the user just made, a 403, a 500) reach the caller untouched — the catch sits before the switchMap.
        return refreshCoordinator.refresh(token).pipe(
          catchError((refreshError: unknown) => {
            // CW-2: a network drop, 429 or 5xx on /refresh keeps the session. C-1: this request (and every request in the
            // cooldown) fails with «تعذّر تجديد الجلسة مؤقتًا…»; the first request after the cooldown tries the refresh again.
            if (!isDefinitiveRefreshFailure(refreshError)) return throwError(() => refreshCoordinator.unavailableError());
            if (tokenStore.endedHere) return throwError(() => refreshError);
            if (isSessionExpiredFailure(refreshError)) writeSignOutNotice('session-expired');
            tokenStore.clear();
            router.navigateByUrl('/login');
            return throwError(() => refreshError);
          }),
          switchMap((tokens) => {
            const retried = request.clone({ setHeaders: { Authorization: `Bearer ${tokens.accessToken}` } });
            return next(retried);
          }),
        );
      }

      // 429 and everything else: propagate untouched. 429 specifically must never be read as a
      // reason to refresh or sign out — it means the shared 10/min/IP auth bucket is exhausted,
      // not that the token is bad.
      return throwError(() => error);
    }),
  );
};
