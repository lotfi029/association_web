import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthTokens } from './auth-tokens.model';
import { LEASE_KEY, LEASE_SETTLE_MS, REFRESH_COOLDOWN_MS, REFRESH_UNAVAILABLE_CODE, RefreshCoordinator, cooldownMs } from './refresh-coordinator';
import { TOKENS_STORAGE_KEY, TokenStore } from './token-store';

const future = () => new Date(Date.now() + 15 * 60_000).toISOString();
const past = () => new Date(Date.now() - 60_000).toISOString();
const pair = (n: string, accessExpiresAt = future()): AuthTokens => ({
  accessToken: `acc-${n}`,
  accessTokenExpiresAt: accessExpiresAt,
  refreshToken: `ref-${n}`,
  refreshTokenExpiresAt: future(),
  mustChangePassword: false,
});
/** Past the lease's 50 ms read-back (CW-3). */
const settle = () => new Promise((r) => setTimeout(r, LEASE_SETTLE_MS + 20));

/** CR-WEB WEB-1 / WEB-6: one rotation across tabs, never a rotated token re-presented, never a resurrected session. */
describe('RefreshCoordinator (WEB-1, WEB-6)', () => {
  let coordinator: RefreshCoordinator;
  let store: TokenStore;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(TOKENS_STORAGE_KEY, JSON.stringify(pair('A', past())));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    coordinator = TestBed.inject(RefreshCoordinator);
    store = TestBed.inject(TokenStore);
    http = TestBed.inject(HttpTestingController);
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

  it('rotates once and saves the new pair before releasing the lease', async () => {
    const result = firstValueFrom(coordinator.refresh('acc-A'));
    const second = firstValueFrom(coordinator.refresh('acc-A'));
    await settle();
    const req = http.expectOne('/api/auth/refresh');
    expect(req.request.body).toEqual({ refreshToken: 'ref-A' });
    expect(JSON.parse(localStorage.getItem(LEASE_KEY) ?? 'null')?.tabId).toBeTruthy();
    req.flush(pair('B'));
    expect((await result).refreshToken).toBe('ref-B');
    expect((await second).refreshToken).toBe('ref-B');
    expect(store.refreshToken()).toBe('ref-B');
    expect(JSON.parse(localStorage.getItem(TOKENS_STORAGE_KEY)!).refreshToken).toBe('ref-B');
    expect(localStorage.getItem(LEASE_KEY)).toBeNull();
  });

  it('uses the pair another tab already rotated — no /refresh call', async () => {
    // Another tab wrote B; this tab still holds A in memory and its request 401'd with acc-A.
    localStorage.setItem(TOKENS_STORAGE_KEY, JSON.stringify(pair('B')));
    const tokens = await firstValueFrom(coordinator.refresh('acc-A'));
    http.expectNone('/api/auth/refresh');
    expect(tokens.refreshToken).toBe('ref-B');
    expect(store.refreshToken()).toBe('ref-B');
  });

  it('does not save a pair that arrives after a sign-out (WEB-6)', async () => {
    const result = firstValueFrom(coordinator.refresh('acc-A'));
    await settle();
    const req = http.expectOne('/api/auth/refresh');
    store.clear();
    req.flush(pair('B'));
    await expect(result).rejects.toThrow();
    expect(localStorage.getItem(TOKENS_STORAGE_KEY)).toBeNull();
    expect(store.tokens()).toBeNull();
  });

  it('a failed refresh clears the session', async () => {
    const result = firstValueFrom(coordinator.refresh('acc-A'));
    await settle();
    http.expectOne('/api/auth/refresh').flush({ status: 401 }, { status: 401, statusText: 'Unauthorized' });
    await expect(result).rejects.toBeTruthy();
    expect(store.tokens()).toBeNull();
  });

  it('a 400 from /refresh also clears the session (CW-2)', async () => {
    const result = firstValueFrom(coordinator.refresh('acc-A'));
    await settle();
    http.expectOne('/api/auth/refresh').flush({ status: 400 }, { status: 400, statusText: 'Bad Request' });
    await expect(result).rejects.toBeTruthy();
    expect(store.tokens()).toBeNull();
  });

  for (const [label, status] of [['429', 429], ['503', 503], ['500', 500]] as const) {
    it(`a ${label} from /refresh keeps the tokens and fails the caller (CW-2)`, async () => {
      const result = firstValueFrom(coordinator.refresh('acc-A'));
      await settle();
      http.expectOne('/api/auth/refresh').flush(null, { status, statusText: 'x' });
      expect(((await result.catch((e: unknown) => e)) as HttpErrorResponse).status).toBe(status);
      expect(store.refreshToken()).toBe('ref-A');
      expect(JSON.parse(localStorage.getItem(TOKENS_STORAGE_KEY)!).refreshToken).toBe('ref-A');
      expect(localStorage.getItem(LEASE_KEY)).toBeNull(); // lease released
    });
  }

  it('a network drop (status 0) keeps the tokens, and the next refresh tries again (CW-2)', async () => {
    const first = firstValueFrom(coordinator.refresh('acc-A'));
    await settle();
    http.expectOne('/api/auth/refresh').error(new ProgressEvent('error'));
    expect(((await first.catch((e: unknown) => e)) as HttpErrorResponse).status).toBe(0);
    expect(store.refreshToken()).toBe('ref-A');
    skip(REFRESH_COOLDOWN_MS + 1);
    const second = firstValueFrom(coordinator.refresh('acc-A'));
    await settle();
    http.expectOne('/api/auth/refresh').flush(pair('B'));
    expect((await second).refreshToken).toBe('ref-B');
  });

  it('C-1: inside the cooldown no /refresh is sent; after it, exactly one', async () => {
    const first = firstValueFrom(coordinator.refresh('acc-A'));
    await settle();
    http.expectOne('/api/auth/refresh').flush(null, { status: 429, statusText: 'Too Many Requests' });
    await first.catch(() => undefined);
    expect(coordinator.inCooldown()).toBe(true);
    for (let i = 0; i < 3; i++) {
      const during = await firstValueFrom(coordinator.refresh('acc-A')).catch((e: unknown) => e);
      expect((during as HttpErrorResponse).error.title).toBe(REFRESH_UNAVAILABLE_CODE);
      expect((during as HttpErrorResponse).status).toBe(429);
    }
    await settle();
    http.expectNone('/api/auth/refresh');
    expect(store.refreshToken()).toBe('ref-A');
    skip(REFRESH_COOLDOWN_MS + 1);
    expect(coordinator.inCooldown()).toBe(false);
    const after = firstValueFrom(coordinator.refresh('acc-A'));
    await settle();
    http.expectOne('/api/auth/refresh').flush(pair('B'));
    expect((await after).refreshToken).toBe('ref-B');
  });

  it('C-1: Retry-After sets the cooldown (seconds, capped at 2 min); none → 10 s', () => {
    expect(cooldownMs(null)).toBe(10_000);
    expect(cooldownMs('30')).toBe(30_000);
    expect(cooldownMs('9999')).toBe(120_000);
    expect(cooldownMs('soon')).toBe(10_000);
  });

  it('a failed refresh keeps a newer pair another tab wrote meanwhile', async () => {
    const result = firstValueFrom(coordinator.refresh('acc-A'));
    await settle();
    const req = http.expectOne('/api/auth/refresh');
    localStorage.setItem(TOKENS_STORAGE_KEY, JSON.stringify(pair('C')));
    req.flush({ status: 401 }, { status: 401, statusText: 'Unauthorized' });
    expect((await result).refreshToken).toBe('ref-C');
    expect(store.refreshToken()).toBe('ref-C');
  });

  it('lease held by another tab: waits for its storage event and uses the pair it wrote (C-1)', async () => {
    localStorage.setItem(LEASE_KEY, JSON.stringify({ tabId: 'other-tab', until: Date.now() + 10_000 }));
    const result = firstValueFrom(coordinator.refresh('acc-A'));
    await settle();
    http.expectNone('/api/auth/refresh');
    localStorage.setItem(TOKENS_STORAGE_KEY, JSON.stringify(pair('B')));
    window.dispatchEvent(new StorageEvent('storage', { key: TOKENS_STORAGE_KEY }));
    expect((await result).refreshToken).toBe('ref-B');
    http.expectNone('/api/auth/refresh');
  });

  it('CW-3: two tabs that both read "no lease" and both write → exactly one holds', async () => {
    // A Map-backed localStorage whose next lease read can be made stale — the other tab read before this one wrote.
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
    const a = TestBed.runInInjectionContext(() => new RefreshCoordinator()) as unknown as { takeLease(): Promise<boolean> | boolean };
    const b = TestBed.runInInjectionContext(() => new RefreshCoordinator()) as unknown as { takeLease(): Promise<boolean> | boolean };
    const first = Promise.resolve(a.takeLease()); // writes A
    staleLeaseReads = 1; // B read "no lease" before A's write reached it
    const second = Promise.resolve(b.takeLease()); // writes B — the last writer
    const holders = (await Promise.all([first, second])).filter(Boolean).length;
    expect(holders).toBe(1);
  });

  it('runs under navigator.locks when the browser has it', async () => {
    const request = vi.fn((_name: string, _opts: unknown, cb: () => Promise<unknown>) => cb());
    vi.stubGlobal('navigator', { ...navigator, locks: { request } });
    const result = firstValueFrom(coordinator.refresh('acc-A'));
    await settle();
    http.expectOne('/api/auth/refresh').flush(pair('B'));
    expect((await result).refreshToken).toBe('ref-B');
    expect(request).toHaveBeenCalledWith('ams.auth.refresh', { mode: 'exclusive' }, expect.any(Function));
    expect(localStorage.getItem(LEASE_KEY)).toBeNull();
  });
});
