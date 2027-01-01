import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TokenStore } from '@core/auth/token-store';
import { authInterceptor } from '@core/http/auth.interceptor';
import { SESSION_NEUTRAL } from '@core/http/session-neutral';
import { NAV_BADGE_SOURCES } from '@core/nav/nav-badge-source';
import { NOTIFICATIONS_WINDOW } from '@core/notifications/notifications-window';
import { PUSH_KEY, pushBrowser } from '@core/notifications/push-browser.fixture';
import { PermissionService } from '@core/permissions/permission.service';
import { Shell } from '@layout/shell/shell';
import { ChangePasswordPage } from '@features/auth/change-password/change-password';
// The windows' own chunk, loaded with this file: a test then times no download, only the window.
import '@features/notifications/notification-list';
import { type FakeDevice, onDevice } from '@util/apple-device.fixture';
import { ToastBus } from '@util/toast-bus';
import { notificationsWindow } from './notifications-window';

const PREFERENCES = '/api/employees/me/preferences';
const DEVICES = '/api/notifications/devices';
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const OFFER = 'فعّل الإشعارات على هذا الجهاز لتصلك حتى والنظام مغلق.';

const SWITCH = 'الإشعارات على هذا الجهاز';
const UNDER = 'تظهر الإشعارات على شاشة هذا الجهاز حتى بعد خروجك التلقائي.';
const UNKNOWN = 'لم تُعرف حالته بعد.';
const BLOCKED = 'الإشعارات محظورة على هذا الجهاز. اسمح بها من إعدادات المتصفح، ثم عد إلى هنا.';
const UNSUPPORTED = 'هذا المتصفح لا يدعم الإشعارات على الجهاز.';
const ADD_FIRST = 'على الآيفون، أضف النظام إلى الشاشة الرئيسية أولًا لتصلك الإشعارات.';
const STEPS = [
  'افتح النظام في متصفح Safari.',
  'اضغط زر المشاركة. إن لم يظهر، فاضغط زر المزيد (•••) أولًا.',
  'اختر «إضافة إلى الشاشة الرئيسية»، ثم «إضافة».',
  'افتح «رواد» من الشاشة الرئيسية وسجّل الدخول.',
  'افتح الإشعارات واضغط «تفعيل».',
];
const FAILED = 'تعذّر تفعيل الإشعارات. حاول مرة أخرى.';

const words = (e: Element | null | undefined): string => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** Web push on this device (association_docs#307): the shell with its bell, the list and the settings; the API is faked at the wire, and
 * the browser's push at its edge. */
describe('push on this device', () => {
  let browser: ReturnType<typeof pushBrowser>;
  let http: HttpTestingController;

  async function open(preferences: object = { pushKey: PUSH_KEY }) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]), provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting(),
        { provide: NAV_BADGE_SOURCES, useValue: [] },
        { provide: PermissionService, useValue: { has: () => false, hasAny: () => false, displayName: () => 'سارة', roles: () => [], employeeId: () => 'sara' } },
        { provide: NOTIFICATIONS_WINDOW, useFactory: notificationsWindow },
      ],
    });
    const later = new Date(Date.now() + 15 * 60_000).toISOString();
    TestBed.inject(TokenStore).set({ accessToken: 'h.e30.s', accessTokenExpiresAt: later, sessionExpiresAt: new Date(Date.now() + 10 * 3600_000).toISOString(), mustChangePassword: false });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(Shell);
    const render = async () => {
      for (let n = 0; n < 3; n++) {
        fixture.detectChanges();
        TestBed.inject(ApplicationRef).tick();
        await new Promise((done) => setTimeout(done));
      }
    };
    await render();
    http.expectOne(PREFERENCES).flush({ menuPins: [], createPins: [], reportPins: [], notificationsBell: true, ...preferences });
    await render();
    http.expectOne('/api/notifications/unread-count').flush({ unread: 0 });
    await render();

    /** What was sent about devices and is not answered yet. */
    const sent = (): TestRequest[] => http.match((r) => r.url.startsWith(DEVICES));
    const press = async (within: Element, text: string) => {
      const button = [...within.querySelectorAll('button')].find((b) => words(b) === text || b.getAttribute('aria-label') === text);
      if (!button) throw new Error(`no button «${text}» in ${[...within.querySelectorAll('button')].map(words).join(' | ')}`);
      button.focus();
      button.click();
      await render();
    };
    const flush = async (request: TestRequest, body: unknown, status = 200) => {
      request.flush(body as never, { status, statusText: status < 400 ? 'OK' : 'Refused' });
      await render();
    };
    /** One request about this device: what it asked, once it is answered. */
    const answer = async (body: unknown, status = 200) => {
      const all = sent();
      expect(all.map((r) => r.request.method)).toEqual(['PUT']);
      await flush(all[0], body, status);
      return { url: all[0].request.url, body: all[0].request.body as unknown, context: all[0].request.context };
    };
    const list = () => document.querySelector('app-notification-list')!;
    const line = () => list().querySelector<HTMLElement>('[data-testid="push-offer"]');
    /** The line as it stands: its text, then its buttons; null: no line. */
    const says = () => line() && [words(line()!.querySelector('p')), ...[...line()!.querySelectorAll('button')].map(words)];
    const openList = async () => {
      await press(fixture.nativeElement as HTMLElement, 'الإشعارات');
      const asked = await vi.waitFor(() => http.expectOne((r) => r.url === '/api/notifications'));
      asked.flush({ items: [], modules: [] });
      await render();
    };
    const openSettings = async () => {
      await openList();
      await press(list(), 'إعدادات الإشعارات');
      http.expectOne('/api/notifications/kinds').flush([]);
      await render();
    };
    const row = () => list().querySelector('[data-testid="push-device"]');
    const turn = () => row()?.querySelector<HTMLElement>('[role="switch"]') ?? null;
    /** The switch of this device: its name, the text under it, and how it stands («none»: there is no switch); null: nothing about it. */
    const device = () => row() && [words(row()!.querySelector('.ns__name')), words(row()!.querySelector('[role="status"]')), turn()?.getAttribute('aria-checked') ?? 'none'];
    const pressTurn = async () => {
      turn()!.click();
      await render();
    };
    /** From the settings of the browser, or another page of it. */
    const comeBack = async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      http.expectOne('/api/notifications/unread-count').flush({ unread: 0 });
      await render();
    };
    const button = (text: string) => [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === text)!;
    const signOut = () => press(fixture.nativeElement as HTMLElement, 'تسجيل الخروج');
    /** The call that ends the session, once it is sent, and where the person is after it. */
    const loggedOut = async () => {
      http.expectOne('/api/auth/logout').flush(null);
      await render();
      return TestBed.inject(Router).url;
    };
    const toasts = () => TestBed.inject(ToastBus).messages().map((m) => m.text);
    return { fixture, render, press, sent, flush, answer, list, line, says, openList, openSettings, device, turn, pressTurn, comeBack, button, signOut, loggedOut, toasts };
  }

  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    browser = pushBrowser();
  });
  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
    browser.restore();
    document.body.innerHTML = '';
  });

  /** A person turned it on here, and left. */
  async function turnedOnBefore(): Promise<string> {
    const w = await open();
    await w.openList();
    await w.press(w.line()!, 'تفعيل');
    const { url } = await w.answer({ isOn: false });
    await w.answer(null, 204);
    leave();
    return url;
  }
  const leave = () => {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
    browser.calls.length = 0;
  };

  it.each([['an API that does not know push', {}], ['a server with no key', { pushKey: null }]])('%s: no line, no switch, no call, and the bell works', async (_, preferences) => {
    await turnedOnBefore();
    const w = await open(preferences);
    await w.openSettings();
    expect(words(w.list())).toContain('لا إشعارات لك الآن');
    expect(w.line()).toBeNull();
    expect(w.device()).toBeNull();
    expect(w.sent()).toEqual([]);
    expect(browser.calls).toEqual([]);
  });

  it('the bell\'s list offers it, and the browser is asked nothing yet', async () => {
    const w = await open();
    await w.openList();
    expect(w.says()).toEqual([OFFER, 'تفعيل', 'ليس الآن']);
    expect(browser.calls).toEqual([]);
    expect(w.sent()).toEqual([]);
  });

  it('«تفعيل»: only then the browser asks; the device is registered and turned on, and the line goes', async () => {
    const w = await open();
    await w.openList();
    await w.press(w.line()!, 'تفعيل');
    expect(browser.calls).toEqual(['ask', 'script /push-sw.js', `subscribe ${PUSH_KEY} true`]);
    const registered = await w.answer({ isOn: false });
    expect(registered.body).toEqual({ endpoint: 'https://fcm.googleapis.com/fcm/send/one', p256dh: 'cDI1NmRo', auth: 'YXV0aA' });
    const number = registered.url.slice(`${DEVICES}/`.length);
    expect(number).toMatch(GUID);
    const on = await w.answer(null, 204);
    expect([on.url, on.body]).toEqual([`${DEVICES}/${number}/on`, { isOn: true }]);
    expect(w.line()).toBeNull();
    // The pressed button is gone; the focus stays in the window, where the switch is found.
    expect(document.activeElement?.getAttribute('aria-label')).toBe('إعدادات الإشعارات');
    expect(w.toasts()).toEqual([]);
  });

  it('«ليس الآن» hides the line on this device for good, and asks nobody', async () => {
    const w = await open();
    await w.openList();
    await w.press(w.line()!, 'ليس الآن');
    expect(w.line()).toBeNull();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('إعدادات الإشعارات');
    leave();
    const again = await open();
    await again.openList();
    expect(again.line()).toBeNull();
    expect(browser.calls).toEqual([]);
    expect(again.sent()).toEqual([]);
  });

  it('blocked: says how to allow it, asks the API nothing, and offers it again once it is allowed', async () => {
    browser.state.answers = 'denied';
    const w = await open();
    await w.openList();
    await w.press(w.line()!, 'تفعيل');
    expect(w.says()).toEqual([BLOCKED, 'تفعيل', 'ليس الآن']);
    expect(w.sent()).toEqual([]);
    browser.state.permission = 'default';
    await w.comeBack();
    expect(w.says()).toEqual([OFFER, 'تفعيل', 'ليس الآن']);
  });

  it('already blocked when the list opens: said at once', async () => {
    browser.state.permission = 'denied';
    const w = await open();
    await w.openList();
    expect(w.says()).toEqual([BLOCKED, 'تفعيل', 'ليس الآن']);
  });

  it('a browser that cannot do it: says so, with nothing to press but the way to hide it', async () => {
    browser.restore();
    vi.stubGlobal('Notification', undefined);
    const w = await open();
    await w.openList();
    expect(w.says()).toEqual([UNSUPPORTED, 'ليس الآن']);
    await w.press(w.line()!, 'ليس الآن');
    expect(w.line()).toBeNull();
  });

  it('failed: says so when the push server gives no address, the API\'s own words when it refuses, and the next press goes through', async () => {
    browser.state.broken = true;
    const w = await open();
    await w.openList();
    await w.press(w.line()!, 'تفعيل');
    expect(w.says()).toEqual([FAILED, 'تفعيل', 'ليس الآن']);
    expect(w.sent()).toEqual([]);

    browser.state.broken = false;
    await w.press(w.line()!, 'تفعيل');
    const { url } = await w.answer({ title: 'Push.AddressRefused', status: 400, detail: UNSUPPORTED }, 400);
    expect(w.says()).toEqual([OFFER, 'تفعيل', 'ليس الآن']);
    expect(w.toasts()).toEqual([UNSUPPORTED]);

    await w.press(w.line()!, 'تفعيل');
    expect((await w.answer({ isOn: false })).url).toBe(url);
    await w.answer(null, 204);
    expect(w.line()).toBeNull();
  });

  it('closing the browser\'s question is no answer: the line stays as it was', async () => {
    browser.state.answers = 'default';
    const w = await open();
    await w.openList();
    await w.press(w.line()!, 'تفعيل');
    expect(w.says()).toEqual([OFFER, 'تفعيل', 'ليس الآن']);
    expect(w.sent()).toEqual([]);
  });

  it('a page that starts here again sends the same number with the address the browser has now, without asking and without renewing the session', async () => {
    const url = await turnedOnBefore();
    browser.state.address = 'https://fcm.googleapis.com/fcm/send/renewed';
    const w = await open();
    const again = await w.answer({ isOn: true });
    expect(again.url).toBe(url);
    expect(again.body).toEqual({ endpoint: 'https://fcm.googleapis.com/fcm/send/renewed', p256dh: 'cDI1NmRo', auth: 'YXV0aA' });
    expect(again.context.get(SESSION_NEUTRAL)).toBe(true);
    expect(browser.calls).not.toContain('ask');
    await w.openList();
    expect(w.line()).toBeNull();
  });

  it('a browser that lost its address gets a new one at the start', async () => {
    await turnedOnBefore();
    browser.state.address = null;
    browser.state.next = 'https://fcm.googleapis.com/fcm/send/two';
    const w = await open();
    expect((await w.answer({ isOn: true })).body).toMatchObject({ endpoint: 'https://fcm.googleapis.com/fcm/send/two' });
  });

  it('until the API says whether it is on here, the list offers nothing; then it does for whom it is off, or when the API refuses the device', async () => {
    await turnedOnBefore();
    for (const [answer, status] of [[{ isOn: false }, 200], [{ title: 'Push.AddressRefused', status: 400, detail: UNSUPPORTED }, 400]] as const) {
      const w = await open();
      await w.openList();
      expect(w.line()).toBeNull();
      await w.answer(answer, status);
      expect(w.says()).toEqual([OFFER, 'تفعيل', 'ليس الآن']);
      expect(w.toasts()).toEqual([]);
      leave();
    }
  });

  describe('a page that starts and hears nothing from the API', () => {
    /** The settings of a device that was on, with the page's own registration not answered yet; the clock is the spec's. */
    const starts = async () => {
      const url = await turnedOnBefore();
      const w = await open();
      await w.openSettings();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      /** The clock goes on, and what the page then does is done. */
      const after = async (seconds: number) => {
        await vi.advanceTimersByTimeAsync(seconds * 1000);
        w.fixture.detectChanges();
      };
      /** The one request that is out, as `status`; 0: the connection is lost. */
      const ends = async (body: unknown, status: number) => {
        const [request, ...more] = w.sent();
        expect([request?.request.url, more.length, request?.request.context.get(SESSION_NEUTRAL)]).toEqual([url, 0, true]);
        if (status) request.flush(body as never, { status, statusText: 'x' });
        else request.error(new ProgressEvent('error'));
        await after(0);
      };
      return { ...w, after, ends };
    };
    afterEach(() => vi.useRealTimers());

    it('asks again by itself after 5, 30 and 120 seconds; until it knows it says neither on nor off, and offers nothing', async () => {
      const w = await starts();
      expect(w.device()).toEqual([SWITCH, UNKNOWN, 'none']);
      for (const [status, seconds] of [[0, 5], [503, 30], [500, 120]] as const) {
        await w.ends(null, status);
        expect([w.device(), w.line(), w.toasts()]).toEqual([[SWITCH, UNKNOWN, 'none'], null, []]);
        await w.after(seconds - 1);
        expect(w.sent()).toEqual([]);
        await w.after(1);
      }
      await w.ends({ isOn: true }, 200);
      expect(w.device()).toEqual([SWITCH, UNDER, 'true']);
    });

    it('stops after these, and asks at once when the person comes back to the page', async () => {
      const w = await starts();
      for (const seconds of [5, 30, 120]) {
        await w.ends(null, 0);
        await w.after(seconds);
      }
      await w.ends(null, 0);
      await w.after(3600);
      expect(w.sent()).toEqual([]);
      vi.useRealTimers();
      await w.comeBack();
      await w.answer({ isOn: true });
      expect(w.device()).toEqual([SWITCH, UNDER, 'true']);
      await w.comeBack();
      expect(w.sent()).toEqual([]);
    });

    it('coming back while it is asking sends no second one; the person gone, it asks no more', async () => {
      const w = await starts();
      document.dispatchEvent(new Event('visibilitychange'));
      await w.after(0);
      http.match('/api/notifications/unread-count');
      await w.ends(null, 0);
      w.fixture.destroy();
      await vi.advanceTimersByTimeAsync(3600_000);
      expect(w.sent()).toEqual([]);
    });
  });

  it('the browser\'s question answered after the person signed out turns it on for nobody', async () => {
    let allow = (): void => undefined;
    const w = await open();
    await w.openList();
    vi.stubGlobal('Notification', { permission: 'default', requestPermission: () => new Promise((done) => (allow = () => done('granted'))) });
    await w.press(w.line()!, 'تفعيل');
    w.fixture.destroy(); // idle: the shell is gone, and the next person signs in
    const next = TestBed.createComponent(Shell);
    next.detectChanges();
    allow();
    await new Promise((done) => setTimeout(done, 5));
    expect(w.sent()).toEqual([]);
    http.match(() => true);
  });

  it('an address made with another key of the server is replaced', async () => {
    await turnedOnBefore();
    browser.state.keyBytes = [4, 9, 9, 9];
    browser.state.next = 'https://fcm.googleapis.com/fcm/send/new-key';
    const w = await open();
    expect((await w.answer({ isOn: true })).body).toMatchObject({ endpoint: 'https://fcm.googleapis.com/fcm/send/new-key' });
    expect(browser.calls).toEqual(['script /push-sw.js', 'unsubscribe', `subscribe ${PUSH_KEY} true`]);
  });

  describe('leaving', () => {
    const PAUSED = /^\/api\/notifications\/devices\/[0-9a-f-]{36}\/paused$/;
    /** A signed-in person whose device is on. */
    async function on(preferences?: object) {
      await turnedOnBefore();
      const w = await open(preferences);
      return w;
    }

    it('the sign-out button pauses the device, then ends the session; the address stays for the next sign-in', async () => {
      const w = await on();
      const { url } = await w.answer({ isOn: true });
      await w.signOut();
      http.expectNone('/api/auth/logout');
      const paused = await w.answer(null, 204);
      expect(paused.url).toBe(`${url}/paused`);
      expect(paused.url).toMatch(PAUSED);
      expect(await w.loggedOut()).toBe('/login');
      expect(browser.calls).not.toContain('unsubscribe');
    });

    it.each([['cannot be reached', 0], ['refuses', 503]])('the API %s at the button: the browser gives its address up, so nothing more comes here, and the person is out', async (_, status) => {
      const w = await on();
      await w.answer({ isOn: true });
      await w.signOut();
      const [paused] = w.sent();
      if (status) paused.flush(null, { status, statusText: 'Refused' });
      else paused.error(new ProgressEvent('error'));
      await w.render();
      expect(browser.state.address).toBeNull();
      expect(await w.loggedOut()).toBe('/login');
    });

    it('no answer at the button: after 5 seconds the browser gives its address up, and the person is out', async () => {
      const w = await on();
      await w.answer({ isOn: true });
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
      try {
        w.button('تسجيل الخروج').click();
        await vi.advanceTimersByTimeAsync(4900);
        expect(w.sent()).toHaveLength(1);
        http.expectNone('/api/auth/logout');
        await vi.advanceTimersByTimeAsync(200);
      } finally {
        vi.useRealTimers();
      }
      expect(browser.state.address).toBeNull();
      expect(await w.loggedOut()).toBe('/login');
    });

    it.each([['an API that does not know push', {}], ['a server with no key', { pushKey: null }]])('%s: the button asks it nothing about the device, and the person is out', async (_, preferences) => {
      const w = await on(preferences);
      await w.signOut();
      expect(w.sent()).toEqual([]);
      // The page cannot tell whether that server still sends here.
      expect(browser.state.address).toBeNull();
      expect(await w.loggedOut()).toBe('/login');
    });

    it('the button pressed while the page still registers: the pause goes after it, for a registration ends a pause', async () => {
      const w = await on();
      await w.signOut();
      const [registering, ...early] = w.sent();
      expect(early).toEqual([]);
      await w.flush(registering, { isOn: true });
      expect((await w.answer(null, 204)).url).toMatch(PAUSED);
      expect(await w.loggedOut()).toBe('/login');
    });

    it.each([['30 minutes without a move', 30 * 60_000], ['the 10 hours of a session', 10 * 3600_000]])('%s end the session and leave the device on', async (_, after) => {
      const w = await on();
      await w.answer({ isOn: true });
      const now = Date.now();
      vi.spyOn(Date, 'now').mockReturnValue(now + after);
      await vi.waitFor(() => http.expectOne('/api/auth/logout').flush(null), { timeout: 3000 });
      vi.mocked(Date.now).mockRestore();
      await w.render();
      expect(w.sent()).toEqual([]);
      expect(browser.state.address).not.toBeNull();
      expect(TestBed.inject(Router).url).toBe('/login');
    });

    describe('from «كلمة مرور جديدة», opened while signed in', () => {
      /** The shell is gone, the session is not. */
      const onPasswordPage = async (w: Awaited<ReturnType<typeof open>>) => {
        w.fixture.destroy();
        const page = TestBed.createComponent(ChangePasswordPage);
        document.body.append(page.nativeElement as HTMLElement);
        const render = async () => {
          page.detectChanges();
          await new Promise((done) => setTimeout(done));
        };
        await render();
        http.match((r) => !r.url.startsWith(DEVICES));
        const press = async () => {
          [...(page.nativeElement as HTMLElement).querySelectorAll('button')].find((b) => words(b) === 'تسجيل الخروج')!.click();
          await render();
        };
        return { press, render };
      };

      it('«تسجيل الخروج» pauses the device as the shell\'s button does, then ends the session', async () => {
        const w = await on();
        const { url } = await w.answer({ isOn: true });
        const page = await onPasswordPage(w);
        await page.press();
        await page.press();
        http.expectNone('/api/auth/logout');
        const [paused, ...more] = w.sent();
        expect([paused.request.url, more.length]).toEqual([`${url}/paused`, 0]);
        paused.flush(null, { status: 204, statusText: 'x' });
        await page.render();
        http.expectOne('/api/auth/logout').flush(null);
        await page.render();
        expect([TestBed.inject(Router).url, browser.state.address !== null]).toEqual(['/login', true]);
      });

      it('with nobody signed in it asks nothing about the device', async () => {
        const w = await on();
        await w.answer({ isOn: true });
        TestBed.inject(TokenStore).clear();
        const page = await onPasswordPage(w);
        await page.press();
        expect(w.sent()).toEqual([]);
        http.expectNone('/api/auth/logout');
        expect(browser.state.address).not.toBeNull();
      });
    });

    it('a device that was never turned on: the button asks nothing about it', async () => {
      const w = await open();
      await w.signOut();
      expect(w.sent()).toEqual([]);
      expect(await w.loggedOut()).toBe('/login');
    });
  });

  describe('the switch in the settings', () => {
    it('blocked: said under it, and it is off, also when the person had turned it on', async () => {
      await turnedOnBefore();
      const w = await open();
      await w.answer({ isOn: true });
      await w.openSettings();
      expect(w.device()).toEqual([SWITCH, UNDER, 'true']);
      browser.state.permission = 'denied';
      await w.comeBack();
      expect(w.device()).toEqual([SWITCH, BLOCKED, 'false']);
    });

    it('allowed again after that: the browser has a new address by then, so the device is registered again', async () => {
      await turnedOnBefore();
      browser.state.permission = 'denied';
      const w = await open();
      await w.openSettings();
      expect(w.sent()).toEqual([]);
      browser.state.permission = 'granted';
      browser.state.address = null;
      browser.state.next = 'https://fcm.googleapis.com/fcm/send/two';
      await w.comeBack();
      expect((await w.answer({ isOn: true })).body).toMatchObject({ endpoint: 'https://fcm.googleapis.com/fcm/send/two' });
      expect(w.device()).toEqual([SWITCH, UNDER, 'true']);
    });

    it('a browser that cannot do it: said, and there is no switch', async () => {
      browser.restore();
      vi.stubGlobal('Notification', undefined);
      const w = await open();
      await w.openSettings();
      expect(w.device()).toEqual([SWITCH, UNSUPPORTED, 'none']);
    });

    it('failed: said under it', async () => {
      browser.state.broken = true;
      const w = await open();
      await w.openSettings();
      await w.pressTurn();
      expect(w.device()).toEqual([SWITCH, FAILED, 'false']);
    });

    it('turns this device on, as the line does, and off again', async () => {
      const w = await open();
      await w.openSettings();
      expect(w.device()).toEqual([SWITCH, UNDER, 'false']);
      expect(w.turn()!.getAttribute('aria-label')).toBe(SWITCH);
      await w.pressTurn();
      const { url } = await w.answer({ isOn: false });
      expect(w.device()).toEqual([SWITCH, UNDER, 'false']);
      expect((await w.answer(null, 204)).body).toEqual({ isOn: true });
      expect(w.device()).toEqual([SWITCH, UNDER, 'true']);
      expect(w.line()).toBeNull();

      await w.pressTurn();
      await w.pressTurn(); // on its way: not asked twice
      const off = await w.answer(null, 204);
      expect([off.url, off.body]).toEqual([`${url}/on`, { isOn: false }]);
      expect(w.device()).toEqual([SWITCH, UNDER, 'false']);
      expect(w.says()).toEqual([OFFER, 'تفعيل', 'ليس الآن']);
    });

    /** On, with the settings open and the press that turns it off sent. */
    const turningOff = async () => {
      await turnedOnBefore();
      const w = await open();
      await w.answer({ isOn: true });
      await w.openSettings();
      await w.pressTurn();
      return w;
    };

    it('turning it off refused: it stays on, and the API says why', async () => {
      const w = await turningOff();
      await w.answer({ title: 'Push.DeviceNotFound', status: 404, detail: 'هذا الجهاز غير مسجّل.' }, 404);
      expect(w.device()).toEqual([SWITCH, UNDER, 'true']);
      expect(w.toasts()).toEqual(['هذا الجهاز غير مسجّل.']);
    });

    it.each([
      ['was done', false, 'انقطع الاتصال قبل وصول الرد، ثم تبيّن أن التغيير حُفظ. لا حاجة إلى إعادة المحاولة.'],
      ['was not done', true, 'انقطع الاتصال قبل وصول الرد، وقد يكون التغيير حُفظ. راجع حالته قبل المحاولة مرة أخرى.'],
    ])('the answer to turning it off was lost: read again, it %s', async (_, isOn, said) => {
      const w = await turningOff();
      w.sent()[0].error(new ProgressEvent('error'));
      await w.render();
      await w.answer({ isOn });
      expect(w.device()).toEqual([SWITCH, UNDER, String(isOn)]);
      expect(w.toasts()).toEqual([said]);
    });

    it('the answer to turning it on was lost: read again, it is off', async () => {
      const w = await open();
      await w.openSettings();
      await w.pressTurn();
      await w.answer({ isOn: false });
      w.sent()[0].error(new ProgressEvent('error'));
      await w.render();
      await w.answer({ isOn: false });
      expect(w.device()).toEqual([SWITCH, UNDER, 'false']);
      expect(w.toasts()).toEqual(['انقطع الاتصال قبل وصول الرد، وقد يكون التغيير حُفظ. راجع حالته قبل المحاولة مرة أخرى.']);
    });

    it('the answer to turning it on was lost, and the one to reading it again: said, and it stands as not known', async () => {
      const w = await open();
      await w.openSettings();
      await w.pressTurn();
      await w.answer({ isOn: false });
      for (let n = 0; n < 2; n++) {
        w.sent()[0].error(new ProgressEvent('error'));
        await w.render();
      }
      expect(w.device()).toEqual([SWITCH, UNKNOWN, 'none']);
      expect(w.toasts()).toEqual(['انقطع الاتصال قبل وصول الرد، وقد يكون التغيير حُفظ. راجع حالته قبل المحاولة مرة أخرى.']);
    });

    it('the answer to turning it on was lost: read again, it is on', async () => {
      const w = await open();
      await w.openSettings();
      await w.pressTurn();
      await w.answer({ isOn: false });
      w.sent()[0].error(new ProgressEvent('error'));
      await w.render();
      await w.answer({ isOn: true });
      expect(w.device()).toEqual([SWITCH, UNDER, 'true']);
      expect(w.toasts()).toEqual(['انقطع الاتصال قبل وصول الرد، ثم تبيّن أن التغيير حُفظ. لا حاجة إلى إعادة المحاولة.']);
    });
  });

  describe('on an iPhone', () => {
    let phone: ReturnType<typeof onDevice> | null = null;
    /** Its browser has no push outside the home screen. */
    const on = (name: FakeDevice, { fromHomeScreen = false } = {}): void => {
      phone = onDevice(name, { fromHomeScreen });
      if (!fromHomeScreen) vi.stubGlobal('PushManager', undefined);
    };
    afterEach(() => {
      phone?.restore();
      phone = null;
    });
    const guide = () => document.querySelector<HTMLElement>('[data-testid="iphone-guide"]');
    const titles = () => [...document.querySelectorAll('[role="dialog"]')].map((d) => words(document.getElementById(d.getAttribute('aria-labelledby')!)));

    it('in the browser, the line offers the way: the five steps with a drawing each, in a window over the list', async () => {
      on('iPhone');
      const w = await open();
      await w.openList();
      expect(w.says()).toEqual([ADD_FIRST, 'الطريقة', 'ليس الآن']);
      expect(guide()).toBeNull();
      await w.press(w.line()!, 'الطريقة');
      const steps = [...guide()!.querySelectorAll('ol > li')];
      expect(steps.map((s) => words(s.querySelector('p')))).toEqual(STEPS);
      expect(steps.map((s) => s.querySelectorAll('svg[aria-hidden="true"]').length)).toEqual([1, 1, 1, 1, 1]);
      expect(guide()!.querySelector('img')).toBeNull();
      expect(titles()).toEqual(['الإشعارات', 'إضافة النظام إلى الشاشة الرئيسية']);
      await w.press(guide()!.closest('[role="dialog"]')!, 'إغلاق');
      expect(titles()).toEqual(['الإشعارات']);
    });

    it('the settings say so too, with the way and no switch, also after «ليس الآن»', async () => {
      on('iPhone');
      const w = await open();
      await w.openList();
      await w.press(w.line()!, 'ليس الآن');
      await w.press(w.list(), 'إعدادات الإشعارات');
      http.expectOne('/api/notifications/kinds').flush([]);
      await w.render();
      expect(w.device()).toEqual([SWITCH, ADD_FIRST, 'none']);
      await w.press(w.list().querySelector('[data-testid="push-device"]')!, 'الطريقة');
      expect(guide()!.querySelectorAll('li').length).toBe(5);
    });

    it('blocked, in the app on the home screen: the settings of the iPhone are named', async () => {
      browser.state.permission = 'denied';
      on('iPhone', { fromHomeScreen: true });
      const w = await open();
      await w.openSettings();
      const said = 'الإشعارات محظورة على هذا الجهاز. اسمح بها من إعدادات الآيفون، ثم عد إلى هنا.';
      expect(w.says()).toEqual([said, 'تفعيل', 'ليس الآن']);
      expect(w.device()).toEqual([SWITCH, said, 'false']);
    });

    it.each([['an API that does not know push', {}], ['a server with no key', { pushKey: null }]])('%s: no line, no way, no guide', async (_, preferences) => {
      on('iPhone');
      const w = await open(preferences);
      await w.openSettings();
      expect([w.line(), w.device(), guide()]).toEqual([null, null, null]);
      expect(words(document.body)).not.toContain('الطريقة');
    });

    it.each<FakeDevice>(['iPad', 'iPad as a Mac', 'Android'])('the browser of an %s has no guide', async (name) => {
      on(name);
      const w = await open();
      await w.openSettings();
      expect(w.says()).toEqual([UNSUPPORTED, 'ليس الآن']);
      expect(w.device()).toEqual([SWITCH, UNSUPPORTED, 'none']);
    });

    it('in the app on the home screen it is turned on as anywhere', async () => {
      on('iPhone', { fromHomeScreen: true });
      const w = await open();
      await w.openList();
      expect(w.says()).toEqual([OFFER, 'تفعيل', 'ليس الآن']);
    });
  });
});
