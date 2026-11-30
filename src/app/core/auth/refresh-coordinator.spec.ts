import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthTokens } from './auth-tokens.model';
import {
  LEASE_KEY,
  LEASE_SETTLE_MS,
  REFRESH_COOLDOWN_MS,
  REFRESH_UNAVAILABLE_CODE,
  RefreshCoordinator,
  SignedOutError,
  cooldownMs,
  isSessionExpiredFailure,
} from './refresh-coordinator';
import { TokenStore } from './token-store';

const future = () => new Date(Date.now() + 15 * 60_000).toISOString();
const past = () => new Date(Date.now() - 60_000).toISOString();
const jwt = (sub: string) => `h.${btoa(JSON.stringify({ sub })).replaceAll('=', '')}.s`;
const tokens = (n: string, accessExpiresAt = future(), sub = 'emp-1'): AuthTokens => ({
  accessToken: `${jwt(sub)}${n}`,
  accessTokenExpiresAt: accessExpiresAt,
  sessionExpiresAt: new Date(Date.now() + 36_000_000).toISOString(),
  mustChangePassword: false,
});
const acc = (n: string) => `${jwt('emp-1')}${n}`;
/** Past the lease's 50 ms read-back (CW-3). */
const settle = () => new Promise((r) => setTimeout(r, LEASE_SETTLE_MS + 20));

/** SEC-3: the cookie refresh - one rotation across tabs, never a rotated cookie re-presented, never a resurrected session. */
describe('RefreshCoordinator (SEC-3, WEB-6, C-1, C-2)', () => {
  let coordinator: RefreshCoordinator;
  let store: TokenStore;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    coordinator = TestBed.inject(RefreshCoordinator);
    store = TestBed.inject(TokenStore);
    http = TestBed.inject(HttpTestingController);
    store.set(tokens('A', past()));
  });
  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    localStorage.clear();
  });
  /** Moves Date.now() only (timers stay real, so settle() still works). */
  const skip = (ms: number) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + ms);
  };

  it('rotates once through the cookie: no body, credentials sent, lease released', async () => {
    const result = firstValueFrom(coordinator.refresh(acc('A')));
    const second = firstValueFrom(coordinator.refresh(acc('A')));
    await settle();
    const req = http.expectOne('/api/auth/refresh');
    expect(req.request.body).toBeNull();
    expect(req.request.withCredentials).toBe(true);
    expect(req.request.headers.has('Authorization')).toBe(false);
    expect(JSON.parse(localStorage.getItem(LEASE_KEY) ?? 'null')?.tabId).toBeTruthy();
    req.flush(tokens('B'));
    expect((await result).accessToken).toBe(acc('B'));
    expect((await second).accessToken).toBe(acc('B'));
    expect(store.accessToken()).toBe(acc('B'));
    expect(localStorage.getItem(LEASE_KEY)).toBeNull();
  });

  it('uses a token another tab already rotated - no /refresh call', async () => {
    store.set(tokens('B')); // arrived on the channel while the failed request was in flight
    const result = await firstValueFrom(coordinator.refresh(acc('A')));
    http.expectNone('/api/auth/refresh');
    expect(result.accessToken).toBe(acc('B'));
  });

  it('does not keep an answer that arrives after a sign-out (WEB-6)', async () => {
    const result = firstValueFrom(coordinator.refresh(acc('A')));
    await settle();
    const req = http.expectOne('/api/auth/refresh');
    store.clear();
    req.flush(tokens('B'));
    await expect(result).rejects.toBeInstanceOf(SignedOutError);
    expect(store.tokens()).toBeNull();
  });

  it('an answer for another employee freezes this tab (C-2)', async () => {
    const result = firstValueFrom(coordinator.refresh(acc('A')));
    await settle();
    http.expectOne('/api/auth/refresh').flush(tokens('X', future(), 'emp-2'));
    await expect(result).rejects.toBeInstanceOf(SignedOutError);
    expect(store.changedElsewhere()).toBe(true);
    expect(store.accessToken()).toBe(acc('A'));
  });

  for (const status of [400, 401] as const) {
    it(`a ${status} from /refresh ends the session (CW-2)`, async () => {
      const result = firstValueFrom(coordinator.refresh(acc('A')));
      await settle();
      http.expectOne('/api/auth/refresh').flush({ title: 'Auth.SessionExpired', status }, { status, statusText: 'x' });
      const error = await result.catch((e: unknown) => e);
      expect(isSessionExpiredFailure(error)).toBe(true);
      expect(store.tokens()).toBeNull();
    });
  }

  for (const status of [429, 503, 500] as const) {
    it(`a ${status} from /refresh keeps the session and fails the caller (CW-2)`, async () => {
      const result = firstValueFrom(coordinator.refresh(acc('A')));
      await settle();
      http.expectOne('/api/auth/refresh').flush(null, { status, statusText: 'x' });
      expect(((await result.catch((e: unknown) => e)) as HttpErrorResponse).status).toBe(status);
      expect(store.accessToken()).toBe(acc('A'));
      expect(localStorage.getItem(LEASE_KEY)).toBeNull();
    });
  }

  it('C-1: inside the cooldown no /refresh is sent; after it, exactly one', async () => {
    const first = firstValueFrom(coordinator.refresh(acc('A')));
    await settle();
    http.expectOne('/api/auth/refresh').flush(null, { status: 429, statusText: 'Too Many Requests' });
    await first.catch(() => undefined);
    expect(coordinator.inCooldown()).toBe(true);
    const during = await firstValueFrom(coordinator.refresh(acc('A'))).catch((e: unknown) => e);
    expect((during as HttpErrorResponse).error.title).toBe(REFRESH_UNAVAILABLE_CODE);
    await settle();
    http.expectNone('/api/auth/refresh');
    skip(REFRESH_COOLDOWN_MS + 1);
    const after = firstValueFrom(coordinator.refresh(acc('A')));
    await settle();
    http.expectOne('/api/auth/refresh').flush(tokens('B'));
    expect((await after).accessToken).toBe(acc('B'));
  });

  it('C-1: Retry-After sets the cooldown (seconds, capped at 2 min); none → 10 s', () => {
    expect(cooldownMs(null)).toBe(10_000);
    expect(cooldownMs('30')).toBe(30_000);
    expect(cooldownMs('9999')).toBe(120_000);
    expect(cooldownMs('soon')).toBe(10_000);
  });

  it('with no session in memory, refresh fails at once; restore() asks the cookie and never throws', async () => {
    store.clear();
    await expect(firstValueFrom(coordinator.refresh(null))).rejects.toBeInstanceOf(SignedOutError);
    http.expectNone('/api/auth/refresh');

    const ok = coordinator.restore();
    await settle();
    http.expectOne('/api/auth/refresh').flush(tokens('R'));
    await ok;
    expect(store.accessToken()).toBe(acc('R'));

    store.clear();
    const none = coordinator.restore();
    await settle();
    http.expectOne('/api/auth/refresh').flush({ title: 'Auth.InvalidRefreshToken' }, { status: 401, statusText: 'x' });
    await expect(none).resolves.toBeUndefined();
    expect(store.isAuthenticated()).toBe(false);
  });

  it('lease held by another tab: waits until it is released, then uses the token that tab posted', async () => {
    localStorage.setItem(LEASE_KEY, JSON.stringify({ tabId: 'other-tab', until: Date.now() + 10_000 }));
    const result = firstValueFrom(coordinator.refresh(acc('A')));
    await settle();
    http.expectNone('/api/auth/refresh');
    store.set(tokens('B'));
    localStorage.removeItem(LEASE_KEY);
    expect((await result).accessToken).toBe(acc('B'));
    http.expectNone('/api/auth/refresh');
  });

  it('CW-3: two tabs that both read "no lease" and both write → exactly one holds', async () => {
    const data = new Map<string, string>();
    let staleLeaseReads = 0;
    const fake = {
      getItem: (k: string) => {
        if (k === LEASE_KEY && staleLeaseReads > 0) {
          staleLeaseReads--;
          return null;
        }
        return data.get(k) ?? null;
      },
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
      clear: () => data.clear(),
    };
    vi.stubGlobal('localStorage', fake);
    const a = TestBed.runInInjectionContext(() => new RefreshCoordinator()) as unknown as { takeLease(): Promise<boolean> };
    const b = TestBed.runInInjectionContext(() => new RefreshCoordinator()) as unknown as { takeLease(): Promise<boolean> };
    const first = a.takeLease();
    staleLeaseReads = 1;
    const second = b.takeLease();
    expect((await Promise.all([first, second])).filter(Boolean).length).toBe(1);
  });

  it('runs under navigator.locks when the browser has it', async () => {
    const request = vi.fn((_name: string, _opts: unknown, cb: () => Promise<unknown>) => cb());
    vi.stubGlobal('navigator', { ...navigator, locks: { request } });
    const result = firstValueFrom(coordinator.refresh(acc('A')));
    await settle();
    http.expectOne('/api/auth/refresh').flush(tokens('B'));
    expect((await result).accessToken).toBe(acc('B'));
    expect(request).toHaveBeenCalledWith('ams.auth.refresh', { mode: 'exclusive' }, expect.any(Function));
  });
});
