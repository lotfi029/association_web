import { TestBed } from '@angular/core/testing';
import { Router, UrlTree } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { authGuard } from '@core/permissions/permission.guard';
import type { AuthTokens } from './auth-tokens.model';
import { AUTH_CHANNEL, type AuthMessage, LEGACY_TOKENS_STORAGE_KEY, TokenStore } from './token-store';

const at = (ms: number) => new Date(Date.now() + ms).toISOString();
const jwt = (sub: string) => `h.${btoa(JSON.stringify({ sub })).replaceAll('=', '')}.s`;
const session = (sub: string, n = '1', sessionEndsIn = 36_000_000): AuthTokens => ({
  accessToken: `${jwt(sub)}${n}`,
  accessTokenExpiresAt: at(900_000),
  sessionExpiresAt: at(sessionEndsIn),
  mustChangePassword: false,
});
const tick = () => new Promise((r) => setTimeout(r, 20));

/** SEC-3: the access token is in memory only; tabs share the session through the `ams.auth` channel. */
describe('TokenStore + authGuard (SEC-3, C-2, WEB-8)', () => {
  let other: BroadcastChannel;
  let heard: AuthMessage[];

  beforeEach(() => {
    localStorage.clear();
    heard = [];
    other = new BroadcastChannel(AUTH_CHANNEL); // "another tab"
    other.onmessage = (e: MessageEvent<AuthMessage>) => heard.push(e.data);
  });
  afterEach(() => {
    other.close();
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('never stores a token, and removes the pre-SEC-3 pair', () => {
    localStorage.setItem(LEGACY_TOKENS_STORAGE_KEY, '{"refreshToken":"old"}');
    const store = TestBed.inject(TokenStore);
    expect(localStorage.getItem(LEGACY_TOKENS_STORAGE_KEY)).toBeNull();
    store.set(session('emp-1'));
    expect(localStorage.length).toBe(0);
    expect(store.isAuthenticated()).toBe(true);
  });

  it('posts its own tokens and an explicit sign-out to the other tabs; a local clear stays local', async () => {
    const store = TestBed.inject(TokenStore);
    store.set(session('emp-1'));
    await tick();
    expect(heard.map((m) => m.type)).toEqual(['tokens']);
    store.clear();
    store.set(session('emp-1', '2'));
    store.clear({ broadcast: true });
    await tick();
    expect(heard.map((m) => m.type)).toEqual(['tokens', 'tokens', 'signed-out']);
  });

  it('adopts the same employee\'s tokens from another tab; another employee or a sign-out freezes it (C-2)', async () => {
    const store = TestBed.inject(TokenStore);
    store.set(session('emp-1', 'A'));
    other.postMessage({ type: 'tokens', tokens: session('emp-1', 'B') } satisfies AuthMessage);
    await tick();
    expect(store.accessToken()).toBe(`${jwt('emp-1')}B`);
    expect(store.changedElsewhere()).toBe(false);
    other.postMessage({ type: 'tokens', tokens: session('emp-2', 'C') } satisfies AuthMessage);
    await tick();
    expect(store.changedElsewhere()).toBe(true);
    expect(store.accessToken()).toBe(`${jwt('emp-1')}B`); // never adopted
    store.clear(); // frozen: nothing changes until reload
    expect(store.isAuthenticated()).toBe(true);
  });

  it('a signed-out tab adopts a sign-in from another tab and never freezes', async () => {
    const store = TestBed.inject(TokenStore);
    other.postMessage({ type: 'signed-out' } satisfies AuthMessage);
    other.postMessage({ type: 'tokens', tokens: session('emp-2') } satisfies AuthMessage);
    await tick();
    expect(store.changedElsewhere()).toBe(false);
    expect(store.isAuthenticated()).toBe(true);
  });

  it('another tab\'s sign-out freezes a signed-in tab', async () => {
    const store = TestBed.inject(TokenStore);
    store.set(session('emp-1'));
    other.postMessage({ type: 'signed-out' } satisfies AuthMessage);
    await tick();
    expect(store.changedElsewhere()).toBe(true);
  });

  it('a session the user ended here stays on screen whatever another tab does, until this tab signs out', async () => {
    const store = TestBed.inject(TokenStore);
    store.set(session('emp-1', 'A'));
    store.endHere();
    other.postMessage({ type: 'signed-out' } satisfies AuthMessage);
    other.postMessage({ type: 'tokens', tokens: session('emp-2', 'B') } satisfies AuthMessage);
    await tick();
    expect(store.changedElsewhere()).toBe(false);
    expect(store.accessToken()).toBe(session('emp-1', 'A').accessToken);
    store.clear();
    other.postMessage({ type: 'tokens', tokens: session('emp-1', 'C') } satisfies AuthMessage);
    await tick();
    expect(store.accessToken()).toBe(session('emp-1', 'C').accessToken);
  });

  it('authGuard: a live session passes; one past its work-day end is cleared and sent to /login', () => {
    const store = TestBed.inject(TokenStore);
    const run = () => TestBed.runInInjectionContext(() => authGuard({} as never, [], {} as never));
    store.set(session('emp-1'));
    expect(run()).toBe(true);
    store.set(session('emp-1', '2', -60_000));
    expect(store.isSessionExpired()).toBe(true);
    const result = run();
    expect(result instanceof UrlTree && TestBed.inject(Router).serializeUrl(result)).toBe('/login');
    expect(store.tokens()).toBeNull();
  });
});
