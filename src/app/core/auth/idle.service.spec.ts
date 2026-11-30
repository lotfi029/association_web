import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AuthTokens } from './auth-tokens.model';
import { IDLE_TIMEOUT_MS, IDLE_WARNING_MS, IdleService } from './idle.service';
import { AUTH_CHANNEL, TokenStore } from './token-store';

const tokens = (sessionMs = 10 * 3_600_000): AuthTokens => ({
  accessToken: `h.${btoa(JSON.stringify({ sub: 'emp-1' })).replaceAll('=', '')}.s`,
  accessTokenExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
  sessionExpiresAt: new Date(Date.now() + sessionMs).toISOString(),
  mustChangePassword: false,
});
const settle = (ms = 20) => new Promise((r) => setTimeout(r, ms));

/** SEC-3: the 28-minute warning, the 30-minute sign-out, activity from another tab, the work-day end. */
describe('IdleService (SEC-3)', () => {
  let idle: IdleService;
  let store: TokenStore;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    store = TestBed.inject(TokenStore);
    idle = TestBed.inject(IdleService);
  });
  afterEach(() => {
    idle.stop();
    TestBed.inject(HttpTestingController).verify();
    TestBed.resetTestingModule();
  });

  it('warns at 28 minutes and ends at 30', () => {
    store.set(tokens());
    idle.start(() => undefined);
    const start = Date.now();
    expect(idle.check(start + IDLE_WARNING_MS - 1000)).toBeNull();
    expect(idle.warningLeftMs()).toBeNull();
    expect(idle.check(start + IDLE_WARNING_MS + 1000)).toBeNull();
    expect(idle.warningLeftMs()).toBeGreaterThan(0);
    expect(idle.check(start + IDLE_TIMEOUT_MS + 1000)).toBe('idle');
  });

  it('activity in another tab resets the clock and hides the warning', async () => {
    store.set(tokens());
    idle.start(() => undefined);
    const start = Date.now();
    idle.check(start + IDLE_WARNING_MS + 1000);
    expect(idle.warningLeftMs()).not.toBeNull();
    const otherTab = new BroadcastChannel(AUTH_CHANNEL);
    otherTab.postMessage({ type: 'activity', at: start + IDLE_WARNING_MS + 2000 });
    await settle();
    otherTab.close();
    expect(idle.warningLeftMs()).toBeNull();
    expect(idle.check(start + IDLE_TIMEOUT_MS + 1000)).toBeNull();
  });

  it('the one-work-day end is reported as session-expired', () => {
    store.set(tokens(-1000));
    idle.start(() => undefined);
    expect(idle.check()).toBe('session-expired');
  });

  it('signed out: nothing to time', () => {
    idle.start(() => undefined);
    expect(idle.check(Date.now() + IDLE_TIMEOUT_MS * 2)).toBeNull();
  });
});
