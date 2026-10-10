import { HttpClient, HttpErrorResponse, HttpParams, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthTokens } from '@core/auth/auth-tokens.model';
import { TOKENS_STORAGE_KEY, TokenStore } from '@core/auth/token-store';
import { authInterceptor } from './auth.interceptor';

const future = () => new Date(Date.now() + 15 * 60_000).toISOString();
const pair = (n: string): AuthTokens => ({
  accessToken: `acc-${n}`,
  accessTokenExpiresAt: future(),
  refreshToken: `ref-${n}`,
  refreshTokenExpiresAt: future(),
  mustChangePassword: false,
});
const settle = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/** CR-WEB WEB-2 / WEB-3 / WEB-4: what the interceptor does with a retried request's error, a 503, and a «+». */
describe('authInterceptor (WEB-2, WEB-3)', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let store: TokenStore;
  const navigateByUrl = vi.fn();

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(TOKENS_STORAGE_KEY, JSON.stringify(pair('A')));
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
  });
  afterEach(() => {
    backend.verify();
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
    expect(retried.request.headers.get('Authorization')).toBe('Bearer acc-B');
    retried.flush({ status: 409, code: 'Lookup.NameTaken' }, { status: 409, statusText: 'Conflict' });
    const error = await result.catch((e: unknown) => e);
    expect((error as HttpErrorResponse).status).toBe(409);
    expect(store.refreshToken()).toBe('ref-B');
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('a failed refresh signs the user out', async () => {
    const result = firstValueFrom(http.get('/api/things'));
    backend.expectOne('/api/things').flush(null, { status: 401, statusText: 'Unauthorized' });
    await settle();
    backend.expectOne('/api/auth/refresh').flush({ status: 401 }, { status: 401, statusText: 'Unauthorized' });
    await expect(result).rejects.toBeTruthy();
    expect(store.tokens()).toBeNull();
    expect(navigateByUrl).toHaveBeenCalledWith('/login');
  });

  for (const status of [429, 503, 0]) {
    it(`/refresh answered ${status}: stays signed in, the request fails with its own 401, the next one refreshes (CW-2)`, async () => {
      const first = firstValueFrom(http.get('/api/things'));
      backend.expectOne('/api/things').flush(null, { status: 401, statusText: 'Unauthorized' });
      await settle();
      const refresh = backend.expectOne('/api/auth/refresh');
      if (status === 0) refresh.error(new ProgressEvent('error'));
      else refresh.flush(null, { status, statusText: 'x' });
      expect(((await first.catch((e: unknown) => e)) as HttpErrorResponse).status).toBe(401);
      expect(store.refreshToken()).toBe('ref-A');
      expect(navigateByUrl).not.toHaveBeenCalled();

      const second = firstValueFrom(http.get('/api/things'));
      backend.expectOne('/api/things').flush(null, { status: 401, statusText: 'Unauthorized' });
      await settle();
      backend.expectOne('/api/auth/refresh').flush(pair('B'));
      await settle();
      backend.expectOne('/api/things').flush({ ok: true });
      expect(await second).toEqual({ ok: true });
      expect(store.refreshToken()).toBe('ref-B');
    });
  }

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
