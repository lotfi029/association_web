import { HttpClient, HttpErrorResponse, HttpParams, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthTokens } from '@core/auth/auth-tokens.model';
import { REFRESH_COOLDOWN_MS, REFRESH_UNAVAILABLE_CODE } from '@core/auth/refresh-coordinator';
import { readSignOutNotice } from '@core/auth/sign-out-notice';
import { AUTH_CHANNEL, SessionChangedError, TokenStore } from '@core/auth/token-store';
import { authInterceptor } from './auth.interceptor';

const future = () => new Date(Date.now() + 15 * 60_000).toISOString();
const jwt = (sub: string, n: string) => `h.${btoa(JSON.stringify({ sub, n })).replaceAll('=', '')}.s`;
const pair = (n: string, sub = 'emp-1'): AuthTokens => ({
  accessToken: jwt(sub, n),
  accessTokenExpiresAt: future(),
  sessionExpiresAt: new Date(Date.now() + 10 * 3_600_000).toISOString(),
  mustChangePassword: false,
});
/** Default: past the refresh lease's 50 ms read-back (CW-3). */
const settle = (ms = 70) => new Promise((r) => setTimeout(r, ms));

/** CR-WEB WEB-2 / WEB-3 / WEB-4: what the interceptor does with a retried request's error, a 503, and a «+». */
describe('authInterceptor (WEB-2, WEB-3)', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let store: TokenStore;
  const navigateByUrl = vi.fn();

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    navigateByUrl.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: Router, useValue: { navigateByUrl } },
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
    store = TestBed.inject(TokenStore);
    store.set(pair('A'));
  });
  afterEach(() => {
    backend.verify();
    vi.useRealTimers();
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('a retried request that gets 409 reaches the caller and keeps the session (WEB-2)', async () => {
    const result = firstValueFrom(http.post('/api/things', { name: 'x' }));
    backend.expectOne('/api/things').flush(null, { status: 401, statusText: 'Unauthorized' });
    await settle();
    backend.expectOne('/api/auth/refresh').flush(pair('B'));
    await settle();
    const retried = backend.expectOne('/api/things');
    expect(retried.request.headers.get('Authorization')).toBe(`Bearer ${pair('B').accessToken}`);
    retried.flush({ status: 409, code: 'Lookup.NameTaken' }, { status: 409, statusText: 'Conflict' });
    const error = await result.catch((e: unknown) => e);
    expect((error as HttpErrorResponse).status).toBe(409);
    expect(store.accessToken()).toBe(pair('B').accessToken);
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('a failed refresh signs the user out', async () => {
    const result = firstValueFrom(http.get('/api/things'));
    backend.expectOne('/api/things').flush(null, { status: 401, statusText: 'Unauthorized' });
    await settle();
    const refresh = backend.expectOne('/api/auth/refresh');
    expect(refresh.request.withCredentials).toBe(true);
    expect(refresh.request.body).toBeNull();
    refresh.flush({ status: 401 }, { status: 401, statusText: 'Unauthorized' });
    await expect(result).rejects.toBeTruthy();
    expect(store.tokens()).toBeNull();
    expect(navigateByUrl).toHaveBeenCalledWith('/login');
  });

  it('SEC-3: a refresh answered Auth.SessionExpired leaves «انتهت جلسة العمل» for the sign-in page', async () => {
    const result = firstValueFrom(http.get('/api/things'));
    backend.expectOne('/api/things').flush(null, { status: 401, statusText: 'Unauthorized' });
    await settle();
    backend
      .expectOne('/api/auth/refresh')
      .flush({ status: 401, title: 'Auth.SessionExpired' }, { status: 401, statusText: 'Unauthorized' });
    await expect(result).rejects.toBeTruthy();
    expect(store.tokens()).toBeNull();
    expect(readSignOutNotice()).toContain('انتهت جلسة العمل');
  });

  for (const status of [429, 503, 0]) {
    it(`/refresh answered ${status}: stays signed in, «تعذّر تجديد الجلسة» at once in the cooldown, then one refresh (CW-2, C-1)`, async () => {
      const first = firstValueFrom(http.get('/api/things'));
      backend.expectOne('/api/things').flush(null, { status: 401, statusText: 'Unauthorized' });
      await settle();
      const refresh = backend.expectOne('/api/auth/refresh');
      if (status === 0) refresh.error(new ProgressEvent('error'));
      else refresh.flush(null, { status, statusText: 'x' });
      const firstError = (await first.catch((e: unknown) => e)) as HttpErrorResponse;
      expect(firstError.status).toBe(status);
      expect(firstError.error.title).toBe(REFRESH_UNAVAILABLE_CODE);
      expect(store.accessToken()).toBe(pair('A').accessToken);
      expect(navigateByUrl).not.toHaveBeenCalled();

      // C-1: inside the cooldown, with the access token expired, a request fails at once — no network call at all.
      store.set({ ...pair('A'), accessTokenExpiresAt: new Date(Date.now() - 1000).toISOString() });
      const during = (await firstValueFrom(http.get('/api/things')).catch((e: unknown) => e)) as HttpErrorResponse;
      expect(during.error.title).toBe(REFRESH_UNAVAILABLE_CODE);
      await settle();
      backend.expectNone('/api/things');
      backend.expectNone('/api/auth/refresh');

      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(Date.now() + REFRESH_COOLDOWN_MS + 1);
      const second = firstValueFrom(http.get('/api/things'));
      backend.expectOne('/api/things').flush(null, { status: 401, statusText: 'Unauthorized' });
      await settle();
      backend.expectOne('/api/auth/refresh').flush(pair('B'));
      await settle();
      backend.expectOne('/api/things').flush({ ok: true });
      expect(await second).toEqual({ ok: true });
      expect(store.accessToken()).toBe(pair('B').accessToken);
    });
  }

  it('C-2: after another employee signs in elsewhere, a request makes 0 network calls', async () => {
    const otherTab = new BroadcastChannel(AUTH_CHANNEL);
    otherTab.postMessage({ type: 'tokens', tokens: pair('Z', 'emp-2') });
    await settle(20);
    otherTab.close();
    expect(store.changedElsewhere()).toBe(true);
    const error = await firstValueFrom(http.get('/api/things')).catch((e: unknown) => e);
    expect(error instanceof SessionChangedError).toBe(true);
    await settle();
    backend.expectNone(() => true);
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('once the user ended their own session here, nothing is sent, and a late 401 sends nobody to /login', async () => {
    const caught = (url: string): Promise<unknown> => firstValueFrom(http.get(url)).catch((e: unknown) => e);
    const late = caught('/api/late');
    const renewing = caught('/api/renewing');
    backend.expectOne('/api/renewing').flush(null, { status: 401, statusText: 'Unauthorized' });
    await settle();
    store.endHere();
    backend.expectOne('/api/late').flush({ type: 'x', title: 'x', status: 401, detail: 'stamp_mismatch' }, { status: 401, statusText: 'Unauthorized' });
    backend.expectOne('/api/auth/refresh').flush({ status: 401 }, { status: 401, statusText: 'Unauthorized' });
    await Promise.all([late, renewing]);
    const refused = caught('/api/things');
    backend.expectNone('/api/things');
    expect((await refused) instanceof SessionChangedError).toBe(true);
    expect(navigateByUrl).not.toHaveBeenCalled();
    expect(store.isAuthenticated()).toBe(true);

    // Signed out, and in again: requests go out as before.
    store.clear();
    store.set(pair('B'));
    const after = caught('/api/things');
    backend.expectOne('/api/things').flush({ ok: true });
    expect(await after).toEqual({ ok: true });
  });

  it('a POST answered 503 is sent exactly once (WEB-3)', async () => {
    const result = firstValueFrom(http.post('/api/things', {}));
    backend.expectOne('/api/things').flush(null, { status: 503, statusText: 'Service Unavailable' });
    expect(((await result.catch((e: unknown) => e)) as HttpErrorResponse).status).toBe(503);
    await settle(700);
    backend.expectNone('/api/things');
  });

  it('a GET answered 503 is still retried (WEB-3)', async () => {
    const result = firstValueFrom(http.get<{ ok: boolean }>('/api/things'));
    backend.expectOne('/api/things').flush(null, { status: 503, statusText: 'Service Unavailable' });
    await settle(600);
    backend.expectOne('/api/things').flush({ ok: true });
    expect((await result).ok).toBe(true);
  });

  it('HttpParams sends «+» as %2B (WEB-4: already true on Angular 22 — this guards it)', () => {
    http.get('/api/search', { params: { q: '+2010 أ+ب' } }).subscribe();
    const req = backend.expectOne((r) => r.url === '/api/search');
    expect(req.request.urlWithParams).toBe('/api/search?q=%2B2010%20%D8%A3%2B%D8%A8');
    expect(new HttpParams().set('q', 'a+b').toString()).toBe('q=a%2Bb');
    req.flush({});
  });
});
