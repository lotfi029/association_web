import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { defer, NEVER, Observable, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IA_GROUPS } from '@core/nav/ia';
import { type IdleEnd, IdleService } from '@core/auth/idle.service';
import { TokenStore } from '@core/auth/token-store';
import { NAV_BADGE_SOURCES } from '@core/nav/nav-badge-source';
import { NOTIFICATIONS_WINDOW } from '@core/notifications/notifications-window';
import { PermissionService } from '@core/permissions/permission.service';
import { leaveGuard } from '@core/router/leave-guard';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { Shell } from './shell';

/** The shell on a phone, its menu opened from the top bar. */
function openPhoneMenu() {
  const fixture = TestBed.createComponent(Shell);
  document.body.append(fixture.nativeElement);
  const el: HTMLElement = fixture.nativeElement;
  const render = () => {
    fixture.detectChanges();
    TestBed.tick();
  };
  render();
  const menuButton = el.querySelector<HTMLButtonElement>('header button[aria-label="القائمة"]')!;
  const isOpen = () => el.querySelector('app-sidebar')!.classList.contains('app-sidebar--open');
  menuButton.click();
  render();
  expect(isOpen()).toBe(true);
  return { el, render, menuButton, isOpen };
}

describe('app-shell: the phone menu', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 900px)', addEventListener: () => undefined, removeEventListener: () => undefined }));
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('«إغلاق» closes it and focus goes back to the top bar\'s menu button', () => {
    const { el, render, menuButton, isOpen } = openPhoneMenu();
    const close = el.querySelector<HTMLButtonElement>('app-sidebar button[aria-label="إغلاق"]')!;
    close.focus();
    close.click();
    render();
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(menuButton);
  });

  it('Escape does the same, and does not take the focus when the menu is closed', () => {
    const { el, render, menuButton, isOpen } = openPhoneMenu();
    const escape = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    el.querySelector<HTMLElement>('[data-nav-id="home"]')!.focus();
    escape();
    render();
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(menuButton);
    menuButton.blur();
    escape();
    expect(document.activeElement).toBe(document.body);
  });
});

/** The shell for a person holding `held` (`null`: everything), each count of `counts` read with its permission. */
function openShell(held: readonly string[] | null, counts: Readonly<Record<string, readonly [permission: string, count: number | Observable<number>]>>) {
  const has = (p: string) => held === null || held.includes(p);
  const asked: string[] = [];
  const sources = Object.entries(counts).map(([key, [permission, count]]) => ({
    key,
    permission,
    load: () => {
      asked.push(key);
      return typeof count === 'number' ? of(count) : count;
    },
  }));
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: NAV_BADGE_SOURCES, useValue: sources },
      {
        provide: PermissionService,
        useValue: { has, hasAny: (ps: readonly string[]) => ps.some(has), displayName: () => 'سارة', roles: () => [], employeeId: () => null },
      },
    ],
  });
  const fixture = TestBed.createComponent(Shell);
  fixture.detectChanges();
  TestBed.tick();
  const el: HTMLElement = fixture.nativeElement;
  const count = (selector: string) => Number(el.querySelector(`${selector} .sb__badge`)?.textContent ?? 0);
  const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);
  return {
    el,
    render: () => {
      fixture.detectChanges();
      TestBed.tick();
    },
    asked,
    count,
    bell: () => [...el.querySelectorAll<HTMLAnchorElement>('[data-bell-key]')].map((a) => `${a.textContent!.trim()} → ${a.getAttribute('href')}`),
    bellTotal: () => sum([...el.querySelectorAll('.tb__pop-count')].map((e) => Number(e.textContent))),
    pagesTotal: () => sum([...el.querySelectorAll('.sb__sub .sb__badge')].map((e) => Number(e.textContent))),
    modulesTotal: () => sum([...el.querySelectorAll('[data-mod-id] .sb__badge')].map((e) => Number(e.textContent))),
  };
}

const COUNTS = {
  dDoc: ['Inventory.StockEntries.View', 5],
  dSa: ['Inventory.StockCounts.View', 2],
  openPo: ['Inventory.PurchaseOrders.View', 4],
  readyLn: ['Kitchen.Production.View', 3],
  fRev: ['Finance.Transactions.View', 0],
} as const;

describe('app-shell: the waiting work', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('the bell, the pages of the menu, the modules and «الرئيسية» all add up to the same number', () => {
    const { count, bellTotal, pagesTotal, modulesTotal } = openShell(null, COUNTS);
    expect([bellTotal(), pagesTotal(), modulesTotal(), count('[data-nav-id="home"]')]).toEqual([12, 12, 12, 12]);
    expect([count('[data-nav-id="docs"]'), count('[data-nav-id="invpo"]'), count('[data-nav-id="ksupply"]')]).toEqual([5, 4, 0]);
  });

  it('each line of the bell says what waits, how much, and opens the page that holds it', () => {
    expect(openShell(null, COUNTS).bell()).toEqual([
      'مستندات مخزون مسودة3 → /inventory/documents?tab=all',
      'تسويات مسودة2 → /inventory/documents?tab=sa',
      'أوامر شراء مفتوحة4 → /inventory/purchase-orders',
      'بنود إنتاج جاهزة للتشغيل3 → /kitchen/production?tab=lines',
    ]);
  });

  it('a count the person has no permission for is neither read nor shown', () => {
    const { asked, bell, pagesTotal } = openShell(['Kitchen.Production.View'], COUNTS);
    expect(asked).toEqual(['readyLn']);
    expect(bell()).toEqual(['بنود إنتاج جاهزة للتشغيل3 → /kitchen/production?tab=lines']);
    expect(pagesTotal()).toBe(3);
  });

  it('nothing waits: the bell says so, its icon has no mark, and the menu has no count', () => {
    const { el } = openShell(null, { fRev: ['Finance.Transactions.View', 0] });
    expect(el.querySelector('.tb__pop')!.textContent).toContain('لا شيء مطلوب منك الآن.');
    expect(el.querySelector('[data-testid="bell"]')!.textContent!.trim()).toBe('');
    expect(el.querySelector('[data-testid="bell"] button')!.getAttribute('aria-label')).toBe('التنبيهات');
    expect(el.querySelector('.tb__dot, .sb__badge, .sb__dot')).toBeNull();
  });

  it('a count still loading: the bell shows what is in, and does not say that nothing waits', () => {
    const { el, bell } = openShell(null, { fRev: ['Finance.Transactions.View', 0], readyLn: ['Kitchen.Production.View', NEVER] });
    expect(bell()).toEqual([]);
    expect(el.querySelector('.tb__pop')!.textContent).toContain('جارٍ التحميل');
    expect(el.querySelector('.tb__pop')!.textContent).not.toContain('لا شيء مطلوب');
  });

  it('a count that failed: the bell says so, and «إعادة المحاولة» reads that count only', () => {
    let down = true;
    const { el, asked, bell, render } = openShell(null, {
      fRev: ['Finance.Transactions.View', 0],
      readyLn: ['Kitchen.Production.View', defer(() => (down ? throwError(() => new Error('down')) : of(4)))],
    });
    const list = el.querySelector('.tb__pop')!;
    expect(list.textContent).toContain('تعذّر تحميل بعض الأرقام.');
    expect(list.textContent).not.toContain('لا شيء مطلوب');
    down = false;
    asked.length = 0;
    list.querySelector<HTMLButtonElement>('[data-testid="load-retry"] button')!.click();
    render();
    expect(asked).toEqual(['readyLn']);
    expect(bell()).toEqual(['بنود إنتاج جاهزة للتشغيل4 → /kitchen/production?tab=lines']);
    expect(list.textContent).not.toContain('تعذّر');
  });

  it('a count the person may not read is not waited for: the bell can say that nothing waits', () => {
    const { el } = openShell(['Finance.Transactions.View'], { fRev: ['Finance.Transactions.View', 0], readyLn: ['Kitchen.Production.View', NEVER] });
    expect(el.querySelector('.tb__pop')!.textContent).toContain('لا شيء مطلوب منك الآن.');
  });
});

describe('app-shell: «المثبّتة»', () => {
  const PREFERENCES = '/api/employees/me/preferences';

  /** The shell of a person holding `held` (`null`: everything), with `menuPins` saved on the server. */
  function openPinned(menuPins: readonly string[], held: readonly string[] | null = null) {
    const has = (p: string) => held === null || held.includes(p);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: PermissionService,
          useValue: { has, hasAny: (ps: readonly string[]) => ps.some(has), displayName: () => 'سارة', roles: () => [], employeeId: () => 'sara' },
        },
      ],
    });
    const fixture = TestBed.createComponent(Shell);
    const el: HTMLElement = fixture.nativeElement;
    const render = () => {
      fixture.detectChanges();
      TestBed.tick();
      fixture.detectChanges();
    };
    render();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(PREFERENCES).flush({ menuPins, createPins: [], reportPins: [] });
    render();
    const pinned = () => [...el.querySelectorAll('[data-pin-nav-id]')].map((e) => e.textContent!.replace(/\s+/g, ' ').trim());
    const pinButton = (id: string) => el.querySelector(`[data-nav-id="${id}"]`)!.parentElement!.querySelector<HTMLButtonElement>('ams-pin-button button')!;
    return { el, http, render, pinned, pinButton };
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
  });

  it('a page pinned from its module shows at once; a refused save takes it back and says so', () => {
    const { el, http, render, pinned, pinButton } = openPinned(['docs']);
    expect(pinned()).toEqual(['المستندات']);
    pinButton('kprod').click();
    render();
    expect(pinned()).toEqual(['المستندات', 'الإنتاج']);
    http.expectOne(PREFERENCES).flush({ menuPins: ['docs'], createPins: [], reportPins: [] });
    http.expectOne(`${PREFERENCES}/menuPins`).error(new ProgressEvent('error'));
    render();
    expect(pinned()).toEqual(['المستندات']);
    expect(el.querySelector('ams-toast')!.textContent).toContain('لم يُحفظ تغيير المثبّتة، فعادت كما كانت.');
  });

  it('two pinned pages with one name each show their module; alone, a page shows only its name', () => {
    const { http, render, pinned, pinButton } = openPinned(['bset', 'docs', 'ksetup']);
    expect(pinned()).toEqual(['الإعدادات · الأسر والكفالات', 'المستندات', 'الإعدادات · المطبخ']);
    pinButton('ksetup').click();
    render();
    expect(pinned()).toEqual(['الإعدادات', 'المستندات']);
    http.expectOne(PREFERENCES);
  });

  it('a pin of a finance page keeps its place under the page\'s new name; the first page of the module is no more «نظرة عامة»', () => {
    expect(openPinned(['invov', 'fov', 'ftx', 'facc', 'ffund']).pinned()).toEqual(['نظرة عامة', 'الحسابات', 'الحركات', 'الخزائن والبنوك', 'الصناديق']);
  });

  it('a pinned page the person may no longer open is not shown', () => {
    expect(openPinned(['kprod', 'docs'], ['Inventory.StockEntries.View']).pinned()).toEqual(['المستندات']);
  });

  it('phone: the menu lists one module, and the pinned pages of every module', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 900px)', addEventListener: () => undefined, removeEventListener: () => undefined }));
    const { el, pinned } = openPinned(['docs', 'kprod']);
    expect(el.querySelectorAll('[data-mod-id]').length).toBe(1);
    expect(pinned()).toEqual(['المستندات', 'الإنتاج']);
  });
});

/** association_docs#293: until the API says that the new bell is open for the person, the bell is the one of the live counts. */
describe('app-shell: the bell «الإشعارات»', () => {
  const PREFERENCES = '/api/employees/me/preferences';
  const NUMBER = '/api/notifications/unread-count';
  const NO_PINS = { menuPins: [], createPins: [], reportPins: [] };

  function open() {
    const opened = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: NAV_BADGE_SOURCES, useValue: [{ key: 'dSa', permission: 'Inventory.StockCounts.View', load: () => of(2) }] },
        { provide: PermissionService, useValue: { has: () => true, hasAny: () => true, displayName: () => 'سارة', roles: () => [], employeeId: () => 'sara' } },
        { provide: NOTIFICATIONS_WINDOW, useValue: { open: opened } },
      ],
    });
    const later = new Date(Date.now() + 15 * 60_000).toISOString();
    TestBed.inject(TokenStore).set({ accessToken: 'h.e30.s', accessTokenExpiresAt: later, sessionExpiresAt: later, mustChangePassword: false });
    const fixture = TestBed.createComponent(Shell);
    const el: HTMLElement = fixture.nativeElement;
    const render = () => {
      fixture.detectChanges();
      TestBed.tick();
      fixture.detectChanges();
    };
    render();
    const http = TestBed.inject(HttpTestingController);
    const bell = () => el.querySelector<HTMLButtonElement>('[data-testid="bell"] button')!;
    /** What a screen reader says, and what stands on the bell. */
    const says = () => [bell().getAttribute('aria-label'), el.querySelector('[data-testid="bell-number"]')?.textContent?.trim() ?? null];
    const answer = (preferences: object) => {
      http.expectOne(PREFERENCES).flush(preferences);
      render();
    };
    const number = (unread: number) => {
      http.expectOne(NUMBER).flush({ unread });
      render();
    };
    return { fixture, el, http, render, bell, says, answer, number, opened };
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => TestBed.resetTestingModule());

  it('an API that does not know it, or says no: the bell of the live counts, and the number is not asked for', () => {
    for (const preferences of [NO_PINS, { ...NO_PINS, notificationsBell: null }, { ...NO_PINS, notificationsBell: false }]) {
      const { el, http, says, answer } = open();
      answer(preferences);
      expect(says()).toEqual(['التنبيهات — 2 بحاجة إلى إجراء', null]);
      expect(el.querySelectorAll('[data-bell-key]').length).toBe(1);
      http.expectNone(NUMBER);
      TestBed.resetTestingModule();
      localStorage.clear();
    }
  });

  it('open: the live counts leave the bell and stay in the menu, and the bell has the number of the unread', () => {
    const { el, says, answer, number } = open();
    answer({ ...NO_PINS, notificationsBell: true });
    expect(says()).toEqual(['الإشعارات', null]);
    number(3);
    expect(says()).toEqual(['الإشعارات، 3 غير مقروء', '3']);
    expect(el.querySelector('[data-bell-key], .tb__pop')).toBeNull();
    expect(el.querySelector('[data-nav-id="docs"] .sb__badge')!.textContent).toBe('2');
  });

  it('says «99+» above 99, and nothing at none', () => {
    for (const [unread, name, mark] of [[0, 'الإشعارات', null], [99, 'الإشعارات، 99 غير مقروء', '99'], [100, 'الإشعارات، 100 غير مقروء', '99+']] as const) {
      const { says, answer, number } = open();
      answer({ ...NO_PINS, notificationsBell: true });
      number(unread);
      expect(says()).toEqual([name, mark]);
      TestBed.resetTestingModule();
    }
  });

  it('opens its window', () => {
    const { bell, answer, number, opened } = open();
    answer({ ...NO_PINS, notificationsBell: true });
    number(1);
    bell().click();
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('after a reload it is there at once, before the API answers', () => {
    const first = open();
    first.answer({ ...NO_PINS, notificationsBell: true });
    TestBed.resetTestingModule();
    const again = open();
    expect(again.says()[0]).toBe('الإشعارات');
    again.answer({ ...NO_PINS, notificationsBell: false });
    expect(again.says()[0]).toBe('التنبيهات — 2 بحاجة إلى إجراء');
  });

  it('the number is asked no more once the shell is gone', () => {
    const { fixture, http, answer } = open();
    answer({ ...NO_PINS, notificationsBell: true });
    const asked = http.expectOne(NUMBER);
    fixture.destroy();
    expect(asked.cancelled).toBe(true);
  });
});

@Component({ template: '' })
class Blank {}

describe('app-shell: the sizes', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('ticket 250: are those of the design system on every page of the menu: no module has smaller ones of its own', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', component: Blank }]), provideHttpClient(), provideHttpClientTesting()] });
    const fixture = TestBed.createComponent(Shell);
    for (const page of IA_GROUPS.flatMap((g) => g.pages)) {
      await TestBed.inject(Router).navigateByUrl(page.path);
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).querySelector('[data-density]'), page.id).toBeNull();
    }
  });
});

describe('app-shell: the warehouse in the header', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('is offered on «نظرة عامة» of the inventory, for it narrows the lists its figures open; not on a page it does not touch', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: Blank }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: () => true, hasAny: () => true, displayName: () => 'سارة', roles: () => [], employeeId: () => null } },
      ],
    });
    const fixture = TestBed.createComponent(Shell);
    const offered = async (url: string): Promise<boolean> => {
      await TestBed.inject(Router).navigateByUrl(url);
      fixture.detectChanges();
      return (fixture.nativeElement as HTMLElement).querySelector('#app-shell-warehouse-scope') !== null;
    };
    expect(await offered('/inventory')).toBe(true);
    expect(await offered('/inventory/items')).toBe(false);
  });
});

describe('app-shell: a module\'s settings, off its menu', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
  });

  async function at(url: string) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: Blank }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: () => true, hasAny: () => true, displayName: () => 'سارة', roles: () => [], employeeId: () => null } },
      ],
    });
    const fixture = TestBed.createComponent(Shell);
    await TestBed.inject(Router).navigateByUrl(url);
    fixture.detectChanges();
    TestBed.tick();
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const marked = (selector: string) => [...el.querySelectorAll(selector)].filter((e) => e.hasAttribute('aria-current')).map((e) => e.getAttribute('data-nav-id') ?? e.getAttribute('data-mod-id') ?? e.getAttribute('data-mod-tab'));
    return { el, marked };
  }

  it('the menu does not list the page, and the module is marked as the place the person is in', async () => {
    const { el, marked } = await at('/finance/settings?tab=projects');
    expect(el.querySelector('[data-nav-id="fset"]')).toBeNull();
    expect(marked('[data-nav-id], [data-mod-id]')).toEqual(['fin']);
    expect(marked('[data-mod-tab]')).toEqual(['fin']);
  });

  it('a listed page is marked itself, and its open module is not', async () => {
    expect((await at('/finance/funds')).marked('[data-nav-id], [data-mod-id]')).toEqual(['ffund']);
  });

  it('phone: the menu lists that module\'s pages', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 900px)', addEventListener: () => undefined, removeEventListener: () => undefined }));
    const { el } = await at('/finance/settings?tab=projects');
    expect([...el.querySelectorAll('[data-mod-id]')].map((m) => m.getAttribute('data-mod-id'))).toEqual(['fin']);
  });
});

describe('app-shell: the phone\'s bar of modules', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('calls each module what the menu calls it, in the owner\'s order, and opens its first page', () => {
    const { el } = openShell(null, {});
    const inMenu = new Map([...el.querySelectorAll('[data-mod-id]')].map((m) => [m.getAttribute('data-mod-id'), m.querySelector('.sb__label')!.textContent!.trim()]));
    const tabs = [...el.querySelectorAll<HTMLAnchorElement>('[data-mod-tab]')];
    expect(tabs.map((t) => t.textContent!.trim())).toEqual(tabs.map((t) => inMenu.get(t.getAttribute('data-mod-tab'))));
    expect(tabs.map((t) => [t.textContent!.trim(), t.getAttribute('href')])).toEqual([
      ['الموارد البشرية', '/employees'],
      ['الأسر والكفالات', '/beneficiaries'],
      ['الحسابات', '/finance'],
      ['المخزون', '/inventory'],
      ['المطبخ', '/kitchen'],
    ]);
  });
});

/** association_docs#234: the inventory's menu for its two default roles (`RoleCatalog.cs` of the API). */
describe('app-shell: the inventory menu', () => {
  afterEach(() => TestBed.resetTestingModule());

  const STOREKEEPER = [
    'Inventory.Categories.View',
    'Inventory.ItemAttributes.View',
    'Inventory.Lending.Manage',
    'Inventory.Lending.View',
    'Inventory.Products.View',
    'Inventory.PurchaseOrders.Manage',
    'Inventory.PurchaseOrders.View',
    'Inventory.Retirement.Request',
    'Inventory.Stock.View',
    'Inventory.StockEntries.Create',
    'Inventory.StockEntries.View',
    'Inventory.SupplierProducts.View',
    'Inventory.Suppliers.View',
    'Inventory.Transactions.View',
    'Inventory.Units.View',
    'Inventory.Warehouses.View',
  ];
  const menu = (held: readonly string[]) => {
    const { el } = openShell(held, {});
    // `Inventory.Suppliers.View` also opens a page of another module (the sponsors), which is left out here.
    const own = IA_GROUPS.find((g) => g.id === 'inv')!.pages.map((p) => p.id);
    return {
      pages: [...el.querySelectorAll('[data-nav-id]')].map((a) => a.getAttribute('data-nav-id')!).filter((id) => own.includes(id)),
      module: el.querySelector('[data-mod-tab="inv"]')?.getAttribute('href') ?? null,
      reports: el.querySelector('[data-nav-id="reports"]') !== null,
    };
  };

  it('«أمين المخزن» lands on «المستندات»: seven pages, without «نظرة عامة», and the reports', () => {
    expect(menu(STOREKEEPER)).toEqual({ pages: ['docs', 'ledger', 'invpo', 'lend', 'items', 'sups', 'invsetup'], module: '/inventory/documents', reports: true });
  });

  it('«مدير المخزون» has the eight and lands on «نظرة عامة»', () => {
    expect(menu([...STOREKEEPER, 'Inventory.Dashboard.View', 'Inventory.Settings.Manage'])).toEqual({
      pages: ['invov', 'docs', 'ledger', 'invpo', 'lend', 'items', 'sups', 'invsetup'],
      module: '/inventory',
      reports: true,
    });
  });

  it.each([
    ['Inventory.Dashboard.View', ['invov']],
    ['Inventory.StockCounts.View', ['docs']],
    ['Inventory.PurchaseOrders.View', ['invpo']],
    ['Inventory.Retirement.Request', ['lend']],
    ['Inventory.Settings.Manage', ['invsetup']],
    ['Inventory.Units.View', ['invsetup']],
    ['Inventory.Reports.View', ['ledger']],
    ['Inventory.Transactions.View', ['ledger']],
    ['Inventory.Stock.View', []],
  ])('a holder of %s only sees %j', (permission, pages) => {
    expect(menu([permission]).pages).toEqual(pages);
  });
});

/** A page that asks before something typed on it is left. */
@Component({ imports: [AmsLeaveConfirm], template: '<ams-leave-confirm />' })
class AskingPage {
  static typed = true;
  private readonly leave = viewChild.required(AmsLeaveConfirm);
  mayLeave(): boolean | Promise<boolean> {
    return this.leave().mayLeave({ saving: false, changed: AskingPage.typed });
  }
}

describe('app-shell: «تسجيل الخروج»', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function at(url: string, typed = true) {
    AskingPage.typed = typed;
    let end: (reason: IdleEnd) => void = () => undefined;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'asks', component: AskingPage, canDeactivate: [leaveGuard] },
          { path: '**', component: Blank },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: IdleService, useValue: { warningLeftMs: signal(null), start: (then: typeof end) => (end = then), stop: () => undefined, extend: () => undefined } },
      ],
    });
    const fixture = TestBed.createComponent(Shell);
    const el: HTMLElement = fixture.nativeElement;
    const settle = async (): Promise<void> => {
      for (let i = 0; i < 3; i++) {
        fixture.detectChanges();
        await new Promise((r) => setTimeout(r));
      }
    };
    await TestBed.inject(Router).navigateByUrl(url);
    await settle();
    const press = async (name: string): Promise<void> => {
      [...el.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent!.trim()) === name)!.click();
      await settle();
    };
    const http = TestBed.inject(HttpTestingController);
    return {
      press,
      settle,
      end: (reason: IdleEnd) => end(reason),
      asks: () => el.querySelector('ams-leave-confirm h2')?.textContent ?? null,
      /** The calls that end the session, sent and not answered yet. */
      logouts: () => http.match('/api/auth/logout'),
      url: () => TestBed.inject(Router).url,
    };
  }

  it('asks first on a page with something unsaved: staying sends nothing, leaving signs out without a second question', async () => {
    const { press, settle, asks, logouts, url } = await at('/asks');
    await press('تسجيل الخروج');
    expect(asks()).toBe('تغييرات لم تُحفظ');
    expect(logouts()).toHaveLength(0);
    await press('متابعة التعديل');
    expect([asks(), logouts().length, url()]).toEqual([null, 0, '/asks']);
    await press('تسجيل الخروج');
    await press('تجاهل التغييرات');
    const [call, ...others] = logouts();
    expect(others).toEqual([]);
    call.flush(null);
    await settle();
    expect([asks(), url()]).toEqual([null, '/login']);
  });

  it.each([
    ['nothing unsaved', '/asks', false],
    ['no question of its own', '/home', true],
  ])('signs out at once on a page with %s', async (_, from, typed) => {
    const { press, settle, asks, logouts, url } = await at(from, typed);
    await press('تسجيل الخروج');
    expect(asks()).toBeNull();
    logouts()[0].flush(null);
    await settle();
    expect(url()).toBe('/login');
  });

  it('a session that ends by itself asks nobody', async () => {
    const { settle, end, asks, logouts, url } = await at('/asks');
    end('idle');
    await settle();
    expect(asks()).toBeNull();
    logouts()[0].flush(null);
    await settle();
    expect(url()).toBe('/login');
  });
});
