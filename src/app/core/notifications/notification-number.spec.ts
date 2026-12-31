import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthTokens } from '@core/auth/auth-tokens.model';
import { TokenStore } from '@core/auth/token-store';
import { authInterceptor } from '@core/http/auth.interceptor';
import { NotificationNumber, notificationNumberInterceptor } from './notification-number';

const URL = '/api/notifications/unread-count';
const MINUTE = 60_000;

const session = (minutes: number): AuthTokens => ({
  accessToken: `h.${btoa(JSON.stringify({ sub: 'emp-1' })).replaceAll('=', '')}.s`,
  accessTokenExpiresAt: new Date(Date.now() + minutes * MINUTE).toISOString(),
  sessionExpiresAt: new Date(Date.now() + 10 * 60 * MINUTE).toISOString(),
  mustChangePassword: false,
});

/** association_docs#293: how the bell's number is kept, with the API faked at the wire. */
describe('NotificationNumber', () => {
  let backend: HttpTestingController;
  let number: NotificationNumber;
  let tokens: TokenStore;
  const navigateByUrl = vi.fn();

  const show = (state: 'visible' | 'hidden') => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
    document.dispatchEvent(new Event('visibilitychange'));
  };
  const answer = (unread: number) => backend.expectOne(URL).flush({ unread });

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-30T09:00:00Z') });
    show('visible');
    navigateByUrl.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor, notificationNumberInterceptor])),
        provideHttpClientTesting(),
        { provide: Router, useValue: { navigateByUrl } },
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    tokens = TestBed.inject(TokenStore);
    tokens.set(session(60));
    number = TestBed.inject(NotificationNumber);
  });
  afterEach(() => {
    number.stop();
    backend.verify();
    TestBed.resetTestingModule();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('is asked at once, and then every minute', () => {
    number.start();
    expect(number.unread()).toBeNull();
    answer(3);
    expect(number.unread()).toBe(3);
    vi.advanceTimersByTime(MINUTE - 1);
    backend.expectNone(URL);
    vi.advanceTimersByTime(1);
    answer(4);
    expect(number.unread()).toBe(4);
  });

  it('is not asked while the page is hidden, and is asked when it shows again', () => {
    number.start();
    answer(1);
    show('hidden');
    vi.advanceTimersByTime(5 * MINUTE);
    backend.expectNone(URL);
    show('visible');
    answer(2);
    expect(number.unread()).toBe(2);
  });

  it('never renews the session, and never ends it', async () => {
    number.start();
    answer(5);
    vi.advanceTimersByTime(MINUTE);
    backend.expectOne(URL).flush(null, { status: 401, statusText: 'Unauthorized' });
    await vi.advanceTimersByTimeAsync(1000); // a renewal waits a moment for the other tabs
    backend.expectNone('/api/auth/refresh');
    expect(tokens.isAuthenticated()).toBe(true);
    expect(navigateByUrl).not.toHaveBeenCalled();
    expect(number.unread()).toBe(5);
  });

  it('is not asked once the token is past its time, and again when the person has renewed it', () => {
    tokens.set(session(1));
    number.start();
    answer(5);
    vi.advanceTimersByTime(3 * MINUTE);
    backend.expectNone(URL);
    tokens.set(session(15));
    vi.advanceTimersByTime(MINUTE);
    answer(6);
    expect(number.unread()).toBe(6);
  });

  it('keeps the last number when a question fails, and asks again a minute later', () => {
    number.start();
    answer(5);
    vi.advanceTimersByTime(MINUTE);
    backend.expectOne(URL).flush(null, { status: 500, statusText: 'x' });
    expect(number.unread()).toBe(5);
    vi.advanceTimersByTime(MINUTE);
    answer(0);
    expect(number.unread()).toBe(0);
  });

  it('is asked once after the person\'s own saves, not after a read or a mark of its own', async () => {
    const http = TestBed.inject(HttpClient);
    const send = async (method: string, url: string, status = 200) => {
      const sent = firstValueFrom(http.request(method, url)).catch(() => undefined);
      backend.expectOne({ method, url }).flush(null, { status, statusText: 'x' });
      await sent;
    };
    number.start();
    answer(1);
    await send('GET', '/api/inventory/items');
    await send('PUT', '/api/notifications/read');
    await send('POST', '/api/inventory/purchase-receipts', 409);
    vi.advanceTimersByTime(5000);
    backend.expectNone(URL);
    await send('POST', '/api/inventory/purchase-receipts');
    await send('POST', '/api/inventory/stock-issues');
    vi.advanceTimersByTime(5000);
    answer(2);
    expect(number.unread()).toBe(2);
  });

  it('nothing is asked before the bell is there or after it is gone, and the number goes with it', async () => {
    vi.advanceTimersByTime(MINUTE);
    show('visible');
    backend.expectNone(URL);
    number.start();
    answer(7);
    number.stop();
    expect(number.unread()).toBeNull();
    vi.advanceTimersByTime(MINUTE);
    show('visible');
    backend.expectNone(URL);
  });
});
