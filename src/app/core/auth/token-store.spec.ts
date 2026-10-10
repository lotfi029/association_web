import { TestBed } from '@angular/core/testing';
import { Router, UrlTree } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authGuard } from '@core/permissions/permission.guard';
import type { AuthTokens } from './auth-tokens.model';
import { TOKENS_STORAGE_KEY, TokenStore } from './token-store';

const at = (ms: number) => new Date(Date.now() + ms).toISOString();
const pair = (n: string, refreshExpiresIn = 86_400_000): AuthTokens => ({
  accessToken: `acc-${n}`,
  accessTokenExpiresAt: at(900_000),
  refreshToken: `ref-${n}`,
  refreshTokenExpiresAt: at(refreshExpiresIn),
  mustChangePassword: false,
});

/** CR-WEB WEB-1 (other tabs' writes are heard) and WEB-8 (an expired refresh token is a finished session). */
describe('TokenStore + authGuard (WEB-1, WEB-8)', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  const jwt = (sub: string) => `h.${btoa(JSON.stringify({ sub })).replaceAll('=', '')}.s`;

  it('adopts the pair another tab writes, and its sign-out (which reloads this tab)', () => {
    const reload = vi.spyOn(TokenStore.prototype as unknown as { sessionChanged: () => void }, 'sessionChanged').mockImplementation(() => undefined);
    localStorage.setItem(TOKENS_STORAGE_KEY, JSON.stringify(pair('A')));
    const store = TestBed.inject(TokenStore);
    expect(store.refreshToken()).toBe('ref-A');
    localStorage.setItem(TOKENS_STORAGE_KEY, JSON.stringify(pair('B')));
    window.dispatchEvent(new StorageEvent('storage', { key: TOKENS_STORAGE_KEY }));
    expect(store.refreshToken()).toBe('ref-B');
    expect(reload).not.toHaveBeenCalled();
    localStorage.removeItem(TOKENS_STORAGE_KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: TOKENS_STORAGE_KEY }));
    expect(store.isAuthenticated()).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    reload.mockRestore();
  });

  it('another tab signing in as a different employee reloads this tab (WEB-5); the same employee does not', () => {
    const reload = vi.spyOn(TokenStore.prototype as unknown as { sessionChanged: () => void }, 'sessionChanged').mockImplementation(() => undefined);
    localStorage.setItem(TOKENS_STORAGE_KEY, JSON.stringify({ ...pair('A'), accessToken: jwt('emp-1') }));
    TestBed.inject(TokenStore);
    localStorage.setItem(TOKENS_STORAGE_KEY, JSON.stringify({ ...pair('B'), accessToken: jwt('emp-1') }));
    window.dispatchEvent(new StorageEvent('storage', { key: TOKENS_STORAGE_KEY }));
    expect(reload).not.toHaveBeenCalled();
    localStorage.setItem(TOKENS_STORAGE_KEY, JSON.stringify({ ...pair('C'), accessToken: jwt('emp-2') }));
    window.dispatchEvent(new StorageEvent('storage', { key: TOKENS_STORAGE_KEY }));
    expect(reload).toHaveBeenCalledTimes(1);
    reload.mockRestore();
  });

  it('ignores other keys', () => {
    localStorage.setItem(TOKENS_STORAGE_KEY, JSON.stringify(pair('A')));
    const store = TestBed.inject(TokenStore);
    localStorage.setItem(TOKENS_STORAGE_KEY, JSON.stringify(pair('B')));
    window.dispatchEvent(new StorageEvent('storage', { key: 'something.else' }));
    expect(store.refreshToken()).toBe('ref-A');
  });

  it('authGuard: a live session passes; an expired refresh token is cleared and sent to /login', () => {
    localStorage.setItem(TOKENS_STORAGE_KEY, JSON.stringify(pair('A')));
    const store = TestBed.inject(TokenStore);
    const run = () => TestBed.runInInjectionContext(() => authGuard({} as never, [], {} as never));
    expect(run()).toBe(true);
    store.set(pair('B', -60_000));
    expect(store.isRefreshTokenExpired()).toBe(true);
    const result = run();
    expect(result instanceof UrlTree && TestBed.inject(Router).serializeUrl(result)).toBe('/login');
    expect(store.tokens()).toBeNull();
  });
});
