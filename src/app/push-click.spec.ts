import { Location } from '@angular/common';
import { Component, inject, provideAppInitializer, signal, viewChild } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MOCK_PLATFORM_LOCATION_CONFIG } from '@angular/common/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TokenStore } from '@core/auth/token-store';
import { authInterceptor } from '@core/http/auth.interceptor';
import { savesInterceptor } from '@core/http/saves.interceptor';
import { PURCHASE_ORDER_WINDOW } from '@core/kitchen/purchase-order-window';
import { NAV_BADGE_SOURCES } from '@core/nav/nav-badge-source';
import { RECORD_WINDOW } from '@core/nav/record-window';
import { NOTIFICATIONS_WINDOW } from '@core/notifications/notifications-window';
import { PushClick } from '@core/notifications/push-click';
import { pushBrowser } from '@core/notifications/push-browser.fixture';
import { PermissionService } from '@core/permissions/permission.service';
import { authGuard } from '@core/permissions/permission.guard';
import { leaveGuard } from '@core/router/leave-guard';
import { ChangePasswordPage } from '@features/auth/change-password/change-password';
import { LoginPage } from '@features/auth/login/login';
import { AccountDrawer } from '@features/finance/accounts/account-drawer';
import { AccountsListPage } from '@features/finance/accounts/accounts-list';
import '@features/inventory/warehouses/drawer/warehouse-drawer';
import { SpnSponsorshipForm } from '@features/sponsors/engine/sponsorships/spn-sponsorship-form';
import { Shell } from '@layout/shell/shell';
// The windows' own chunks, loaded with this file: a test then times no download, only the window.
import '@features/notifications/notification-list';
import '@features/notifications/notification-records';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsSegmented } from '@ui/segmented/segmented';
import { ToastBus } from '@util/toast-bus';
import { App } from './app';
import { notificationsWindow } from './notifications-window';
import { recordWindow } from './record-window';

const ONE = '6f1d2c3b-4a59-4e68-8f70-112233445566';
const TWO = '0a9b8c7d-6e5f-4a3b-9c2d-1e0f00112233';
const N = '/api/notifications';
const TITLE = 'لا يعرف التطبيق هذا النوع بعد';
const DONE = 'تم، ولا شيء ينتظر هنا.';
/** An answer that has not come yet. */
const WAITS = Symbol('waits');

@Component({ template: '<p>صفحة</p>' })
class Plain {}

/** A page that asks before what is typed on it is left. */
@Component({ imports: [AmsLeaveConfirm], template: '<p data-testid="typed">ما كُتب</p><ams-leave-confirm />' })
class Asking {
  static typed = false;
  static saving = false;
  private readonly leave = viewChild.required(AmsLeaveConfirm);
  mayLeave(): boolean | Promise<boolean> {
    return this.leave().mayLeave({ saving: Asking.saving, changed: Asking.typed });
  }
}
/** A page that never asks, with a form in a window over it. */
@Component({ imports: [AmsQuickCreate], template: '<ams-quick-create [open]="true" [dirty]="typed" title="جديد"><p data-testid="typed">ما كُتب</p></ams-quick-create>' })
class Windowed {
  static typed = false;
  protected readonly typed = Windowed.typed;
}
/** Windows whose caller says nothing of what is typed in them. */
@Component({
  imports: [AmsDialog, AmsDrawer, AmsSegmented],
  template: `
    @if (kind === 'dialog') {
      <ams-dialog [open]="true" [busy]="busy()" title="سؤال"><input data-testid="typed" /><ams-segmented [options]="[{ value: 'a', label: 'أ' }, { value: 'b', label: 'ب' }]" value="a" /></ams-dialog>
    } @else {
      <ams-drawer [open]="true" title="سجل" sizeKey="x">
        <input type="search" />
        <ams-segmented [options]="[{ value: 'a', label: 'أ' }, { value: 'b', label: 'ب' }]" value="a" />
        @if (editing()) {<input data-testid="typed" />}
      </ams-drawer>
    }
  `,
})
class Silent {
  static kind = 'dialog';
  protected readonly kind = Silent.kind;
  readonly busy = signal(false);
  readonly editing = signal(true);
}
@Component({ imports: [SpnSponsorshipForm], template: '<app-spn-sponsorship-form [open]="true" />' })
class Sponsorship {}
@Component({ imports: [AccountDrawer], template: '<app-account-drawer accountId="box" />' })
class Account {}

const words = (e: Element | null | undefined): string => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
const token = (sub: string): string => `h.${btoa(JSON.stringify({ sub })).replaceAll('=', '')}.s`;
const session = (sub = 'sara', mustChangePassword = false) => ({
  accessToken: token(sub), mustChangePassword,
  accessTokenExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(), sessionExpiresAt: new Date(Date.now() + 10 * 3600_000).toISOString(),
});

/** A press on a push (association_docs#310): the whole app from its address to the window; the API is faked at the wire, and the browser's
 * script at what it tells the page. */
describe('a press on a push', () => {
  let browser: ReturnType<typeof pushBrowser>;
  let http: HttpTestingController;
  let fixture: ComponentFixture<App>;
  /** Every request that was answered, or left waiting, as «METHOD url». */
  let calls: string[];
  /** The API's answers; a function may refuse. */
  let answers: Record<string, unknown>;

  class Refusal {
    constructor(readonly status: number, readonly code: string | null = null, readonly detail = '') {}
  }

  const answer = (): void => {
    for (const request of http.match((r) => answers[`${r.method} ${r.url}`] !== WAITS)) {
      const { method, url } = request.request;
      calls.push(`${method} ${url}`);
      const body = answers[`${method} ${url}`];
      if (body instanceof Refusal) request.flush(body.code && { title: body.code, status: body.status, detail: body.detail }, { status: body.status, statusText: 'x' });
      else request.flush((body ?? null) as never);
    }
  };
  const settle = async (): Promise<void> => {
    for (let n = 0; n < 6; n++) {
      fixture.detectChanges();
      await new Promise((done) => setTimeout(done));
      answer();
    }
  };
  const until = (check: () => void) => vi.waitFor(async () => (await settle(), check()), { timeout: 10_000, interval: 5 });

  /** The app opens at an address, signed in or not. */
  async function open(address = '/home', { as = 'sara' as string | null, mustChange = false, mayAll = false } = {}): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        { provide: MOCK_PLATFORM_LOCATION_CONFIG, useValue: { startUrl: `http://localhost${address}`, appBaseHref: '/' } },
        provideRouter([
          { path: '', pathMatch: 'full', redirectTo: () => '/home' },
          { path: 'login', component: LoginPage },
          { path: 'not-authorized', component: Plain },
          { path: 'change-password', component: ChangePasswordPage },
          { path: '', component: Shell, canMatch: [authGuard], children: [{ path: 'home', component: Plain }, { path: 'page', component: Plain }, { path: 'asks', component: Asking, canDeactivate: [leaveGuard] }, { path: 'window', component: Windowed }, { path: 'silent', component: Silent }, { path: 'accounts', component: AccountsListPage }, { path: 'account', component: Account }, { path: 'sponsorship', component: Sponsorship }] },
          { path: '**', redirectTo: () => '/home' },
        ]),
        provideHttpClient(withInterceptors([savesInterceptor, authInterceptor])), provideHttpClientTesting(),
        // As `app.config.ts`.
        provideAppInitializer(() => void inject(PushClick)),
        { provide: NAV_BADGE_SOURCES, useValue: [] },
        { provide: NOTIFICATIONS_WINDOW, useFactory: notificationsWindow },
        { provide: RECORD_WINDOW, useFactory: recordWindow },
        { provide: PURCHASE_ORDER_WINDOW, useValue: { open: () => undefined } },
        ...(mayAll ? [{ provide: PermissionService, useValue: { has: () => true, hasAny: () => true, displayName: () => 'سارة', roles: () => [], employeeId: () => 'sara' } }] : []),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    if (as) TestBed.inject(TokenStore).set(session(as, mustChange));
    fixture = TestBed.createComponent(App);
    document.body.append(fixture.nativeElement as HTMLElement);
    TestBed.inject(Router).initialNavigation();
    await settle();
  }

  /** The tab is read again: only what the browser keeps is left. */
  function reload(): void {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
  }
  const type = async (label: string, value: string): Promise<void> => {
    const id = [...document.querySelectorAll('label')].find((l) => words(l) === label)!.htmlFor;
    const input = document.querySelector<HTMLInputElement>(`#${id}`)!;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
  };
  const submit = async (): Promise<void> => {
    document.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await settle();
    await settle();
  };
  const signIn = async (mustChange = false): Promise<void> => {
    await settle();
    answers['POST /api/auth/login'] = session('sara', mustChange);
    await type('اسم المستخدم أو البريد الإلكتروني', 'sara.m');
    await type('كلمة المرور', 'secret-1');
    await submit();
  };

  const url = () => TestBed.inject(Router).url;
  const one = () => document.querySelector('app-notification-records');
  const list = () => document.querySelector('app-notification-list');
  const toasts = () => TestBed.inject(ToastBus).messages().map((m) => m.text);
  const asked = (id: string) => calls.filter((c) => c === `GET ${N}/${id}`).length;
  const detail = (id: string, over: object = {}) => ({ id, kind: 9999, module: 'me', titleAr: TITLE, total: 2, records: [{ recordId: 'a', nameAr: 'الأول' }, { recordId: 'b', nameAr: 'الثاني' }], ...over });

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    Asking.typed = Asking.saving = false;
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    browser = pushBrowser();
    calls = [];
    answers = {
      'GET /api/employees/me/preferences': { menuPins: [], createPins: [], reportPins: [], notificationsBell: true },
      [`GET ${N}/unread-count`]: { unread: 1 },
      [`GET ${N}`]: { items: [], modules: [] },
      [`GET ${N}/${ONE}`]: detail(ONE),
      [`GET ${N}/${TWO}`]: detail(TWO, { titleAr: 'إشعار ثانٍ' }),
    };
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
    browser.restore();
    document.body.innerHTML = '';
  });

  describe('with the app open', () => {
    it('opens that notification over the page on screen, and marks it read', async () => {
      await open('/page');
      browser.tell({ notification: ONE });
      await until(() => expect(words(one())).toContain('الأول'));
      expect(words(one()!.querySelector('h2'))).toBe(TITLE);
      expect(calls).toContain(`PUT ${N}/${ONE}/read`);
      expect([url(), list()]).toEqual(['/page', null]);
    });

    it('one about no single notification opens the list', async () => {
      await open('/page');
      browser.tell({ notification: 'list' });
      await until(() => expect(words(list())).toContain('لا إشعارات لك الآن'));
      expect([url(), one()]).toEqual(['/page', null]);
    });

    it.each([['an address', 'https://evil.example/'], ['a path', '../../auth/logout'], ['nothing', undefined]])('%s in the place of a notification opens nothing', async (_, notification) => {
      await open('/page');
      calls.length = 0;
      browser.tell({ notification });
      await settle();
      expect([url(), one(), list(), calls]).toEqual(['/page', null, null, []]);
    });

    it('one of another employee, or that is gone: said in the server\'s words, and the person\'s own list opens', async () => {
      answers[`GET ${N}/${ONE}`] = new Refusal(404, 'Notification.NotFound', 'الإشعار غير موجود.');
      await open('/page');
      browser.tell({ notification: ONE });
      await until(() => expect(words(list())).toContain('لا إشعارات لك الآن'));
      expect([toasts(), one(), url()]).toEqual([['الإشعار غير موجود.'], null, '/page']);
      expect(calls).not.toContain(`PUT ${N}/${ONE}/read`);
    });

    it('one that a colleague finished says «تم»', async () => {
      answers[`GET ${N}/${ONE}`] = detail(ONE, { total: 1, records: [] });
      await open('/page');
      browser.tell({ notification: ONE });
      await until(() => expect(words(one())).toContain(DONE));
      expect(toasts()).toEqual([]);
    });
  });

  it('on a page outside the frame of the app: it opens over «الرئيسية»', async () => {
    await open('/not-authorized');
    browser.tell({ notification: ONE });
    await until(() => expect(words(one())).toContain('الأول'));
    expect(url()).toBe('/home');
  });

  it('while «هل ما زلت تعمل؟» is asked: the press is an answer, and the page stays', async () => {
    await open('/page');
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 28.5 * 60_000);
    await until(() => expect(words(document.querySelector('[data-testid="idle-warning"]'))).toContain('هل ما زلت تعمل؟'));
    browser.tell({ notification: ONE });
    await until(() => expect(words(one())).toContain('الأول'));
    expect([url(), document.querySelector('[data-testid="idle-warning"]')]).toEqual(['/page', null]);
    vi.mocked(Date.now).mockRestore();
  });

  describe('with something typed and not saved', () => {
    const ASKS = 'تغييرات لم تُحفظ';
    const question = () => [...document.querySelectorAll('ams-leave-confirm h2')].map(words);
    const press = async (text: string) => {
      [...document.querySelectorAll('ams-leave-confirm button')].find((b) => words(b) === text)!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle();
    };

    describe.each([['on the page', '/asks', Asking], ['in a window over it', '/window', Windowed]] as const)('%s', (_, at, page) => {
      it('asks first; «no» keeps the page, and the press is forgotten', async () => {
        page.typed = true;
        await open(at);
        browser.tell({ notification: ONE });
        await until(() => expect(question()).toEqual([ASKS]));
        expect(asked(ONE)).toBe(0);
        await press('متابعة التعديل');
        expect([question(), url(), asked(ONE), one(), words(document.querySelector('[data-testid="typed"]'))]).toEqual([[], at, 0, null, 'ما كُتب']);
        reload();
        await open('/page');
        expect([one(), asked(ONE)]).toEqual([null, 0]);
      });

      it('«yes» leaves it, with no second question, and the notification opens', async () => {
        page.typed = true;
        await open(at);
        browser.tell({ notification: ONE });
        await until(() => expect(question()).toEqual([ASKS]));
        await press('تجاهل التغييرات');
        await until(() => expect(words(one())).toContain('الأول'));
        expect([question(), url(), document.querySelector('[data-testid="typed"]')]).toEqual([[], '/home', null]);
      });

      it('another push pressed while it asks: one question, and the last one opens', async () => {
        page.typed = true;
        await open(at);
        browser.tell({ notification: ONE });
        await until(() => expect(question()).toEqual([ASKS]));
        browser.tell({ notification: TWO });
        await settle();
        expect(question()).toEqual([ASKS]);
        await press('تجاهل التغييرات');
        await until(() => expect(words(one()?.querySelector('h2'))).toBe('إشعار ثانٍ'));
        expect(asked(ONE)).toBe(0);
      });
    });

    it('the question over a window is at the side, where it lies above every form (`confirm-dialog.scss`)', async () => {
      Windowed.typed = true;
      await open('/window');
      browser.tell({ notification: ONE });
      await until(() => expect(document.querySelector('ams-leave-confirm [data-testid="confirm-window"]')).not.toBeNull());
    });

    it('nothing typed: a page stays under the notification, and a window over it goes, for it would hide it', async () => {
      Asking.typed = Windowed.typed = false;
      await open('/asks');
      browser.tell({ notification: ONE });
      await until(() => expect(words(one())).toContain('الأول'));
      expect([question(), url()]).toEqual([[], '/asks']);
      reload();
      await open('/window');
      browser.tell({ notification: ONE });
      await until(() => expect(words(one())).toContain('الأول'));
      expect([question(), document.querySelector('[data-testid="typed"]')]).toEqual([[], null]);
    });

    describe('in a window whose page says nothing of it', () => {
      const write = async (field: HTMLInputElement, value = 'ما كُتب') => {
        field.value = value;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        await settle();
      };
      const field = (label: string) => {
        const id = [...document.querySelectorAll('label')].find((l) => words(l) === label)?.htmlFor;
        if (!id) throw new Error(`no field «${label}» in ${words(document.body)}`);
        return document.querySelector<HTMLInputElement>(`#${id}`)!;
      };
      const button = async (text: string) => {
        const all = [...document.querySelectorAll('button')].filter((b) => !b.closest('ams-leave-confirm'));
        const found = all.find((b) => words(b) === text);
        if (!found) throw new Error(`no button «${text}» in ${all.map(words).join(' | ')}`);
        found.click();
        await settle();
      };
      const typed = () => document.querySelector<HTMLInputElement>('input[data-testid="typed"]')!;
      const silent = () => fixture.debugElement.query(By.directive(Silent)).componentInstance as Silent;
      /** A press asks, and «no» leaves what was typed where it is. */
      const asks = async (still: () => string) => {
        browser.tell({ notification: ONE });
        await until(() => expect(question()).toEqual([ASKS]));
        await press('متابعة التعديل');
        expect([asked(ONE), one(), still()]).toEqual([0, null, 'ما كُتب']);
      };
      const opensUnasked = async () => {
        browser.tell({ notification: ONE });
        await until(() => expect(words(one())).toContain('الأول'));
        expect(question()).toEqual([]);
      };
      const WAREHOUSE = { id: 'w1', code: 'W1', nameAr: 'المخزن', warehouseType: 'Main', categoryId: 'c', categoryNameAr: 'عام', address: null, notes: null, isActive: true, requireReceiving: false };
      /** The window of a warehouse over another page, in its edit. */
      const editWarehouse = async () => {
        answers['GET /api/inventory/warehouses'] = [WAREHOUSE];
        await open('/page', { mayAll: true });
        TestBed.inject(RECORD_WINDOW).open({ kind: 'warehouse', id: 'w1' }, () => undefined);
        await until(() => expect(document.querySelector('app-warehouse-drawer')).not.toBeNull());
        await button('تعديل');
      };

      it('a new account', async () => {
        answers['GET /api/finance/accounts'] = [];
        await open('/accounts', { mayAll: true });
        await button('حساب جديد');
        await write(field('الاسم'));
        await asks(() => field('الاسم').value);
      });

      it('the edit of an account', async () => {
        answers['GET /api/finance/accounts/box'] = { id: 'box', number: 'FAC_1', nameAr: 'الخزينة', type: 'Cash', balance: 1, isActive: true, openingBalance: 0, openingDate: '2026-12-01', createdAtUtc: '2026-12-01T08:00:00Z', pendingIn: 0, pendingOut: 0, funds: [] };
        await open('/account', { mayAll: true });
        const info = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => words(t) === 'بيانات الحساب');
        info?.click();
        await settle();
        await button('تعديل');
        await write(field('الاسم'));
        await asks(() => field('الاسم').value);
      });

      it('a sponsorship', async () => {
        await open('/sponsorship', { mayAll: true });
        await write(field('اسم الكفالة'));
        await asks(() => field('اسم الكفالة').value);
      });

      it('the edit of a warehouse over another page; saved, it asks no more', async () => {
        await editWarehouse();
        await write(field('الاسم'));
        await asks(() => field('الاسم').value);
        answers['PUT /api/inventory/warehouses/w1'] = null;
        await button('حفظ');
        await opensUnasked();
      });

      it('only read, a window is left unasked, also when something was looked for in it', async () => {
        Silent.kind = 'drawer';
        await open('/silent');
        await write(document.querySelector<HTMLInputElement>('input[type="search"]')!);
        await opensUnasked();
      });

      it.each(['dialog', 'drawer'])('a choice by a button counts as typed: %s', async (kind) => {
        Silent.kind = kind;
        await open('/silent');
        await button('ب');
        browser.tell({ notification: ONE });
        await until(() => expect(question()).toEqual([ASKS]));
      });

      it('typed in a part of a record that is out of sight now, and not saved: asks', async () => {
        Silent.kind = 'drawer';
        await open('/silent');
        await write(typed());
        silent().editing.set(false);
        await settle();
        browser.tell({ notification: ONE });
        await until(() => expect(question()).toEqual([ASKS]));
      });

      describe('while something is saved, nothing is closed and the press waits', () => {
        const waited = async () => {
          await new Promise((done) => setTimeout(done, 500));
          await settle();
          expect([question(), asked(ONE), one()]).toEqual([[], 0, null]);
        };

        it('in a window that says it is busy; then it asks about what is typed', async () => {
          Silent.kind = 'dialog';
          await open('/silent');
          await write(typed());
          silent().busy.set(true);
          await settle();
          browser.tell({ notification: ONE });
          await waited();
          expect(typed().value).toBe('ما كُتب');
          silent().busy.set(false);
          await until(() => expect(question()).toEqual([ASKS]));
        });

        it('in a window that does not say so', async () => {
          await editWarehouse();
          await write(field('الاسم'));
          answers['PUT /api/inventory/warehouses/w1'] = WAITS;
          await button('حفظ');
          browser.tell({ notification: ONE });
          await waited();
          expect(document.querySelector('app-warehouse-drawer')).not.toBeNull();
          answers['PUT /api/inventory/warehouses/w1'] = null;
          await until(() => expect(words(one())).toContain('الأول'));
          expect(question()).toEqual([]);
        });

        it('on the page itself', async () => {
          Asking.typed = true;
          Asking.saving = true;
          await open('/asks');
          browser.tell({ notification: ONE });
          await waited();
          Asking.saving = Asking.typed = false;
          await until(() => expect(words(one())).toContain('الأول'));
          expect([question(), url()]).toEqual([[], '/asks']);
        });

        it('and the session ends meanwhile: the press waits for the next sign-in', async () => {
          Asking.saving = true;
          await open('/asks');
          browser.tell({ notification: ONE });
          await waited();
          const now = Date.now();
          vi.spyOn(Date, 'now').mockReturnValue(now + 31 * 60_000);
          await until(() => expect(url()).toBe('/login'));
          vi.mocked(Date.now).mockRestore();
          Asking.saving = false;
          await signIn();
          await until(() => expect(words(one())).toContain('الأول'));
        });
      });
    });

    it('«yes», and «الرئيسية» cannot be opened: said, and what is typed later is still asked about', async () => {
      Asking.typed = true;
      await open('/asks');
      const router = TestBed.inject(Router);
      const move = vi.spyOn(router, 'navigateByUrl').mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'));
      browser.tell({ notification: ONE });
      await until(() => expect(question()).toEqual([ASKS]));
      await press('تجاهل التغييرات');
      await until(() => expect(toasts()).toEqual(['تعذّر فتح الإشعارات.']));
      expect([url(), one()]).toEqual(['/asks', null]);
      move.mockRestore();
      void router.navigateByUrl('/page');
      await until(() => expect(question()).toEqual([ASKS]));
      expect(url()).toBe('/asks');
    });
  });

  describe('with the app closed', () => {
    it('it opens on that notification, once: the address keeps nothing of it', async () => {
      await open(`/home?notification=${ONE}`);
      await until(() => expect(words(one())).toContain('الأول'));
      expect(url()).toBe('/home');
      const address = TestBed.inject(Location).path();
      reload();
      await open(address);
      expect([url(), one(), list()]).toEqual(['/home', null, null]);
    });

    it('a browser that already knows the person\'s bell: the same', async () => {
      localStorage.setItem('ams.bell.sara', 'true');
      await open(`/home?notification=${ONE}`);
      await until(() => expect(words(one())).toContain('الأول'));
    });

    it('it opens on the list', async () => {
      await open('/home?notification=list');
      await until(() => expect(list()).not.toBeNull());
      expect(url()).toBe('/home');
    });
  });

  describe('signed out', () => {
    it('leads to the notification after the sign-in', async () => {
      await open(`/home?notification=${ONE}`, { as: null });
      expect([url(), asked(ONE)]).toEqual(['/login', 0]);
      await signIn();
      await until(() => expect(words(one())).toContain('الأول'));
      expect(url()).toBe('/home');
    });

    it('with the app open on the sign-in page: the same', async () => {
      await open('/login', { as: null });
      browser.tell({ notification: ONE });
      await settle();
      expect(url()).toBe('/login');
      await signIn();
      await until(() => expect(words(one())).toContain('الأول'));
    });

    it('the page read again before the sign-in still leads there', async () => {
      await open(`/home?notification=${ONE}`, { as: null });
      reload();
      await open('/login', { as: null });
      await signIn();
      await until(() => expect(words(one())).toContain('الأول'));
    });

    it('leads there after a password that must be changed first', async () => {
      await open(`/home?notification=${ONE}`, { as: null });
      await signIn(true);
      expect([url(), asked(ONE)]).toEqual(['/change-password', 0]);
      answers['POST /api/auth/login'] = session();
      await type('كلمة المرور الحالية', 'given-1');
      await type('كلمة المرور الجديدة', 'mine-22');
      await submit();
      await until(() => expect(words(one())).toContain('الأول'));
      expect(url()).toBe('/home');
    });

    describe.each([['a notification', ONE, () => one(), 'الأول'], ['the list', 'list', () => list(), 'لا إشعارات لك الآن']] as const)('%s', (_, target, window, holds) => {
      it.each([
        ['the session ended meanwhile', { 'POST /api/auth/refresh': new Refusal(401, 'Auth.InvalidRefreshToken') }, new Refusal(401), '/login'],
        ['the password must be changed first', {}, new Refusal(401, 'x', 'must_change_password'), '/change-password'],
      ])('%s: nothing is said of it, and it opens after the sign-in', async (_, others, refusal, leads) => {
        const read = target === ONE ? `GET ${N}/${ONE}` : `GET ${N}`;
        const answered = answers[read];
        Object.assign(answers, others, { [read]: refusal });
        await open('/page');
        browser.tell({ notification: target });
        await until(() => expect(url()).toBe(leads));
        expect([toasts(), one(), list()]).toEqual([[], null, null]);
        answers[read] = answered;
        reload();
        await open('/login', { as: null });
        await signIn();
        await until(() => expect(words(window())).toContain(holds));
      });
    });

    it('a computer that slept past the 30 minutes: signed out as always, and it opens after the sign-in', async () => {
      await open('/page');
      const now = Date.now();
      vi.spyOn(Date, 'now').mockReturnValue(now + 31 * 60_000);
      browser.tell({ notification: ONE });
      await until(() => expect(url()).toBe('/login'));
      vi.mocked(Date.now).mockRestore();
      expect(asked(ONE)).toBe(0);
      await signIn();
      await until(() => expect(words(one())).toContain('الأول'));
    });

    it('signed out for being idle, with no push pressed: the sign-in leads to «الرئيسية»', async () => {
      await open(`/home?notification=${ONE}`);
      await until(() => expect(one()).not.toBeNull());
      const now = Date.now();
      vi.spyOn(Date, 'now').mockReturnValue(now + 31 * 60_000);
      await until(() => expect(url()).toBe('/login'));
      vi.mocked(Date.now).mockRestore();
      await signIn();
      expect([url(), one(), list()]).toEqual(['/home', null, null]);
    });

    it.each([
      ['no push', '/home'],
      ['a page of the app', '/page'],
      ['a foreign address for the notification', '/home?notification=https://evil.example/'],
      ['one without its protocol', '/home?notification=//evil.example'],
      ['a page for the notification', '/home?notification=/page'],
      ['an address to return to', '/login?returnUrl=https://evil.example/&notification=//evil.example'],
    ])('%s: the sign-in leads to «الرئيسية»', async (_, address) => {
      await open(address, { as: null });
      expect(url()).toMatch(/^\/login/);
      await signIn();
      expect([url(), one(), list()]).toEqual(['/home', null, null]);
      expect(calls.filter((c) => c.includes('evil') || c === `GET ${N}`)).toEqual([]);
    });
  });
});
