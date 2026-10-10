import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthTokens } from './auth-tokens.model';
import { LEASE_KEY, RefreshCoordinator } from './refresh-coordinator';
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
const settle = () => new Promise((r) => setTimeout(r, 0));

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
    localStorage.clear();
  });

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
