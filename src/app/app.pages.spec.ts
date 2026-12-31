import { HttpBackend, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Route, Router, UrlSegment } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLOSE_PROGRAM } from '@core/nav/close-program';
import { canOpen, IA_GROUPS, tabAnyOf } from '@core/nav/ia';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { RECORD_PAGES, RecordPageKind, recordPageAnyOf, recordPageLink } from '@core/nav/record-pages';
import { PURCHASE_ORDER_WINDOW } from '@core/kitchen/purchase-order-window';
import { RECORD_WINDOW } from '@core/nav/record-window';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, FinancePermissions, HrPermissions, IdentityPermissions, InventoryPermissions, KitchenPermissions, SettingsPermissions, SuppliersPermissions } from '@core/permissions/permissions';
import { leaveGuard } from '@core/router/leave-guard';
import { LEGACY_ROUTES } from '@core/router/legacy-routes';
import type { EmployeeRecordRouteData } from '@features/employees/record/employee-record';
import { KITCHEN_PO_PAGE_READ } from '@features/kitchen-store/po-page';
import { EmployeeExceptions } from '@features/permissions/exceptions/employee-exceptions';
// The chunks «التقارير» loads, loaded with this file: a test then times no download, only the page.
import '@features/finance/categories/categories-list';
import '@features/finance/funds/funds-list';
import '@features/finance/loans/setup/loan-types-section';
import '@features/finance/reports/finance-report-registry';
import '@features/finance/settings/finance-settings-page';
import '@features/inventory/documents/list/documents-list';
import '@features/inventory/items/attributes/attributes-tab';
import '@features/inventory/items/groups/groups-tab';
import '@features/inventory/items/list/items-list';
import '@features/inventory/items/uoms/uoms-tab';
import '@features/inventory/lending/lendings-tab';
import '@features/inventory/lending/now-tab';
import '@features/inventory/lending/retirement-tab';
import '@features/inventory/lending/units-tab';
import '@features/inventory/reports/report-registry';
import '@features/inventory/reports/reports-page';
import '@features/inventory/reports/stock-ledger-page';
import '@features/inventory/warehouses/drawer/warehouse-drawer';
import '@features/inventory/warehouses/list/warehouses-list';
import '@features/kitchen/reports/report-registry';
import '@features/kitchen/lines/production-lines-list';
import '@features/kitchen/masters/meals-list';
import '@features/kitchen/meals-out/meal-distributions-list';
import '@features/kitchen/meals-out/meal-waste-list';
import '@features/kitchen/store/kitchen-store-tab';
import '@features/kitchen/store/material-out-list';
import '@features/kitchen/supply/requests-and-transfers-tab';
import '@features/kitchen-store/purchase-orders-page';
import '@features/suppliers/list/suppliers-list';
import '@features/suppliers/types/supplier-types-tab';
import '@layout/hub/report-catalog';
import type { DetailRouteData } from '@layout/detail/detail-page';
import type { HubRouteData } from '@layout/hub/hub-page';
import { PAGE_RELOAD } from '@layout/session-notice/page-reload';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { detailRoutes, hubRoutes, missingLoaders } from './app.pages';

const ID = '0193a000-0000-7000-8000-000000000042';

/** SFW: the nine record pages are detail routes under their modules; the kitchen PO page is guarded by its read. */
describe('detailRoutes (SFW)', () => {
  const match = (url: string): Route | undefined => {
    const segments = url.split('/').filter(Boolean).map((p) => new UrlSegment(p, {}));
    return detailRoutes().find((r) => r.matcher?.(segments, {} as never, {} as never));
  };

  it.each([
    ['inventory/purchase-orders', 'invpo'],
    ['kitchen/supply/purchase-orders', 'ksupply'],
    ['suppliers', 'sups'],
    ['inventory/warehouses', 'invsetup'],
    ['finance/transactions', 'ftx'],
    ['finance/accounts', 'facc'],
    ['finance/funds', 'ffund'],
    ['finance/reconciliations', 'facc'],
  ])('/%s/<guid> is a detail page of %s', (prefix, pageId) => {
    const route = match(`${prefix}/${ID}`);
    expect((route?.data as DetailRouteData | undefined)?.pageId).toBe(pageId);
    // a word after the prefix is never a detail page (the hub's tabs and the redirects own those)
    expect((match(`${prefix}/register`)?.data as DetailRouteData | undefined)?.pageId).not.toBe(pageId);
  });

  const canMatch = (route: Route, held: readonly string[]): boolean => {
      TestBed.configureTestingModule({
        providers: [provideRouter([]), { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)) } }],
      });
      const result = TestBed.runInInjectionContext(() => (route.canMatch![0] as (r: Route, s: UrlSegment[]) => unknown)(route, []));
      TestBed.resetTestingModule();
      return result === true;
  };

  it('the kitchen PO page is guarded by KITCHEN_PO_PAGE_READ, not the kitchen tab', () => {
    const route = match(`kitchen/supply/purchase-orders/${ID}`)!;
    const run = (held: readonly string[]) => canMatch(route, held);
    expect(run(['Kitchen.Store.View'])).toBe(false);
    for (const p of KITCHEN_PO_PAGE_READ) expect(run([p])).toBe(true);
    expect(run(['Inventory.PurchaseOrders.View'])).toBe(false);
  });

  it('«أكمل ما بدأته»: where a draft is continued opens with no more than the permission its list is read with', () => {
    for (const [prefix, permission] of [
      ['kitchen/lines', 'Kitchen.Production.View'],
      ['inventory/purchase-orders', 'Inventory.PurchaseOrders.View'],
      ['finance/loans', 'Finance.Loans.View'],
      ['kitchen/meal-distributions', 'Kitchen.MealDistributions.View'],
    ]) {
      expect(canMatch(match(`${prefix}/${ID}`)!, [permission]), prefix).toBe(true);
      expect(canMatch(match(`${prefix}/${ID}`)!, []), prefix).toBe(false);
    }
    for (const [path, tab, permission] of [
      ['/finance/transactions', 'register', 'Finance.Transactions.View'],
      ['/finance/accounts', 'reconciliations', 'Finance.Reconciliation.View'],
      ['/inventory/lending', 'lendings', 'Inventory.Lending.View'],
    ]) {
      expect(canOpen(path, (p) => p === permission, tab), tab).toBe(true);
    }
  });

  /** Every permission in the catalog (the leaves of the module objects). */
  const catalog = (() => {
    const out: string[] = [];
    const walk = (o: unknown): void => {
      if (typeof o === 'string') out.push(o);
      else if (o && typeof o === 'object') Object.values(o).forEach(walk);
    };
    [HrPermissions, IdentityPermissions, SettingsPermissions, InventoryPermissions, SuppliersPermissions, BeneficiariesPermissions, KitchenPermissions, FinancePermissions].forEach(walk);
    return [...new Set(out)];
  })();

  it.each(Object.keys(RECORD_PAGES) as RecordPageKind[])(
    'SFW-FIX-4: %s - the route and the window\'s «فتح كصفحة» open with exactly the same permissions',
    (kind) => {
      const page = RECORD_PAGES[kind];
      const route = match(`${page.prefix}/${ID}`)!;
      const data = route.data as DetailRouteData;
      expect([data.pageId, data.tabId]).toEqual([page.pageId, page.tabId]);
      const anyOf = recordPageAnyOf(kind);
      expect(anyOf.length).toBeGreaterThan(0);
      for (const p of anyOf) {
        expect(canMatch(route, [p])).toBe(true);
        expect(recordPageLink(kind, ID, (x) => x === p)).toBe(`/${page.prefix}/${ID}`);
      }
      // everything else in the catalog opens neither
      const rest = catalog.filter((p) => !anyOf.includes(p as never));
      expect(canMatch(route, rest)).toBe(false);
      expect(recordPageLink(kind, ID, (x) => rest.includes(x))).toBeNull();
    },
  );

  it('SFW-FIX-4: a missing tab fails closed; no id, no link', () => {
    expect(tabAnyOf('no-such-page', 'no-such-tab')).toEqual([]);
    expect(tabAnyOf('settings', 'no-such-tab')).toEqual([]);
    expect(recordPageLink('fund', null, () => true)).toBeNull();
  });
});

/** #67, #101: «الإعدادات» and the kitchen's settings ask before an unsaved card is left, also when just the section in the address changes. */
describe('hubRoutes: leaving an unsaved card', () => {
  it('is asked on «الإعدادات», the kitchen\'s, the finance and the inventory ones, and every section has its screen', () => {
    const route = (path: string): Route => hubRoutes().find((r) => r.path === path)!;
    for (const path of ['settings', 'kitchen/setup', 'finance/settings', 'inventory/setup']) {
      expect(route(path).canDeactivate, path).toEqual([leaveGuard]);
      expect(route(path).runGuardsAndResolvers, path).toBe('paramsOrQueryParamsChange');
    }
    expect(route('reports').canDeactivate).toBeUndefined();
    expect(missingLoaders()).toEqual([]);
  });

  it('is asked on a role\'s page and a warehouse\'s', () => {
    expect(recordRoute('roles')!.canDeactivate).toEqual([leaveGuard]);
    expect(recordRoute('inventory/warehouses')!.canDeactivate).toEqual([leaveGuard]);
  });

  it('is asked on «الموظفون», also when only the open person changes, and on an employee\'s page', () => {
    const list = hubRoutes().find((r) => r.path === 'employees')!;
    expect(list.canDeactivate).toEqual([leaveGuard]);
    expect(list.runGuardsAndResolvers).toBe('paramsOrQueryParamsChange');
    expect(recordRoute('employees')!.canDeactivate).toEqual([leaveGuard]);
  });
});

/** A route that opens the forms, confirmations and reasons of its screens at the side. */
const side = (route: Route | undefined): boolean =>
  (route?.providers ?? []).some((p) => (p as { provide?: unknown; useValue?: unknown }).provide === AMS_WINDOW_PLACEMENT && (p as { useValue?: unknown }).useValue === 'side');
/** The page of a record: `<prefix>/<guid>`. */
const recordRoute = (prefix: string): Route | undefined => {
  const segments = `${prefix}/${ID}`.split('/').map((p) => new UrlSegment(p, {}));
  return detailRoutes().find((r) => r.matcher?.(segments, {} as never, {} as never));
};

/** The finance pages, through the real redirects: no window is centred, and an old address opens its screen. */
describe('the finance routes', () => {
  beforeEach(() => {
    localStorage.clear();
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  });
  afterEach(() => TestBed.resetTestingModule());

  it('windows open at the side on every page of the group and on every finance record\'s page', () => {
    const paths = IA_GROUPS.find((g) => g.id === 'fin')!.pages.map((p) => p.path.slice(1));
    expect(paths.length).toBe(6);
    expect(paths.filter((path) => !side(hubRoutes().find((r) => r.path === path)))).toEqual([]);
    const records = ['finance/loans', ...Object.values(RECORD_PAGES).map((p) => p.prefix).filter((prefix) => prefix.startsWith('finance/'))];
    expect([...records].sort()).toEqual(['finance/accounts', 'finance/funds', 'finance/loans', 'finance/reconciliations', 'finance/transactions']);
    expect(records.filter((prefix) => !side(recordRoute(prefix)))).toEqual([]);
  });

  const FUND = { id: ID, code: 'SCH', nameAr: 'صندوق التعليم', kind: 'Other', isSystem: false, isActive: true, notes: null, balance: 0, cashBalance: 0, bankBalance: 0, accountCount: 0 };
  const bodies = (url: string): unknown => (url === `/api/finance/funds/${ID}` ? FUND : []);
  const handle = (req: { url: string }) => of(new HttpResponse({ body: bodies(req.url) }));

  it('a fund\'s page asks before a typed name is left, and stays or goes by the answer', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([...detailRoutes(), { path: 'home', children: [] }]),
        provideHttpClient(),
        { provide: CLOSE_PROGRAM, useValue: { open: () => undefined } },
        { provide: HttpBackend, useValue: { handle } },
        { provide: PermissionService, useValue: { employeeId: signal('sara'), has: () => true, hasAny: () => true } },
      ],
    });
    const harness = await RouterTestingHarness.create(`/finance/funds/${ID}`);
    const el = harness.fixture.nativeElement as HTMLElement;
    const router = TestBed.inject(Router);
    const found = <T extends Element>(find: () => T | null | undefined): Promise<T> =>
      vi.waitFor(
        () => {
          harness.detectChanges();
          const it = find();
          expect(it).toBeTruthy();
          return it!;
        },
        { timeout: 4000, interval: 20 },
      );
    const button = (name: string) => found(() => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === name));
    (await found(() => [...el.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => t.textContent?.trim() === 'الإعدادات'))).click();
    const name = await found(() => el.querySelector<HTMLInputElement>('[data-testid="fund-form"] input'));
    name.value = 'صندوق المدارس';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    harness.detectChanges();

    const stays = router.navigateByUrl('/home');
    (await button('متابعة التعديل')).click();
    expect(await stays).toBe(false);
    expect(router.url).toBe(`/finance/funds/${ID}`);
    const goes = router.navigateByUrl('/home');
    (await button('تجاهل التغييرات')).click();
    expect(await goes).toBe(true);
    expect(router.url).toBe('/home');
  });

  it('a money document\'s page asks before something typed is left', async () => {
    const doc = { id: ID, number: 'EXP_0001', type: 'Expense', status: 'Draft', date: '2026-12-20', amount: 5, accountId: 'a', accountNameAr: 'الخزينة', categoryId: 'c', createdBy: 'sara', isSystemGenerated: false, hasAttachment: false };
    const { harness, el } = await start(`/finance/transactions/${ID}`, null, (url) => (url === `/api/finance/transactions/${ID}` ? doc : []));
    const router = TestBed.inject(Router);
    const until = (check: () => void) =>
      vi.waitFor(
        () => {
          harness.detectChanges();
          check();
        },
        { timeout: 4000, interval: 20 },
      );
    const reference = () => [...el.querySelectorAll('label')].find((l) => l.textContent?.trim() === 'المرجع');
    await until(() => expect(reference()).toBeDefined());
    const input = el.querySelector<HTMLInputElement>(`#${reference()!.htmlFor}`)!;
    const question = () => el.querySelector('[data-testid="confirm-window"]');
    const answer = async (label: string) => {
      await until(() => expect(question()?.textContent).toContain('تغييرات لم تُحفظ'));
      [...question()!.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!.click();
    };
    input.value = 'م-1';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    harness.detectChanges();

    const stays = router.navigateByUrl('/not-authorized');
    await answer('متابعة التعديل');
    expect(await stays).toBe(false);
    expect([router.url, input.value]).toEqual([`/finance/transactions/${ID}`, 'م-1']);
    const leaves = router.navigateByUrl('/not-authorized');
    await answer('تجاهل التغييرات');
    expect(await leaves).toBe(true);
  });

  const FUNDS = 'app-funds-list-page';
  const CATEGORIES = 'app-categories-list-page';
  const SETTINGS = 'app-finance-settings-page';
  const LOAN_TYPES = 'app-loan-types-section';

  it.each([
    // Who holds everything: the first choice of the redirect.
    [null, '/finance/settings', '/finance/settings?tab=categories', CATEGORIES],
    [null, '/finance/settings?tab=settings', '/finance/settings?tab=settings', SETTINGS],
    [null, '/finance/settings?tab=funds', '/finance/funds', FUNDS],
    [null, '/finance/settings?new=1', '/finance/funds?new=1', FUNDS],
    [null, '/settings?s=funds', '/finance/funds', FUNDS],
    [null, '/finance/categories', '/finance/settings?tab=categories', CATEGORIES],
    [null, '/settings?s=categories', '/finance/settings?tab=categories', CATEGORIES],
    [null, '/settings?s=finance', '/finance/settings?tab=settings', SETTINGS],
    [null, '/finance/loans?tab=setup', '/finance/settings?tab=loan-types', LOAN_TYPES],
    // One permission only: the bare address opens the tab that is theirs, and never refuses them.
    [['Finance.Settings.Manage'], '/finance/settings', '/finance/settings?tab=settings', SETTINGS],
    [['Finance.Categories.View'], '/finance/settings', '/finance/settings?tab=categories', CATEGORIES],
    [['Finance.Loans.View'], '/finance/settings', '/finance/settings?tab=loan-types', LOAN_TYPES],
    [['Finance.Loans.View'], '/finance/loans?tab=setup', '/finance/settings?tab=loan-types', LOAN_TYPES],
    [['Finance.Funds.View'], '/finance/funds', '/finance/funds', FUNDS],
    [['Finance.Funds.View'], '/finance/settings?tab=funds', '/finance/funds', FUNDS],
  ] as const)('a holder of %j: %s opens %s', async (held, from, to, screen) => {
    const { harness, el } = await start(from, held);
    await vi.waitFor(
      () => {
        harness.detectChanges();
        expect(TestBed.inject(Router).url).toBe(to);
        expect(el.querySelector(screen)).not.toBeNull();
      },
      { timeout: 4000, interval: 20 },
    );
  });

  it('a fund and a category open from an old address in their own window, on the page that lists them', async () => {
    for (const [from, to] of [
      [`/finance/settings?open=${ID}`, `/finance/funds?open=${ID}`],
      [`/finance/settings?tab=funds&open=${ID}`, `/finance/funds?open=${ID}`],
      [`/settings?s=categories&open=${ID}`, `/finance/settings?open=${ID}&tab=categories`],
    ]) {
      const { harness, el } = await start(from, null);
      await vi.waitFor(
        () => {
          harness.detectChanges();
          expect(TestBed.inject(Router).url).toBe(to);
          expect(el.querySelector('.ams-drawer[role="dialog"]')).not.toBeNull();
        },
        { timeout: 4000, interval: 20 },
      );
      TestBed.resetTestingModule();
    }
  });

  async function start(url: string, held: readonly string[] | null, body: (url: string) => unknown = bodies) {
    const has = (p: string) => held === null || held.includes(p);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([...LEGACY_ROUTES, ...detailRoutes(), ...hubRoutes(), { path: 'not-authorized', children: [] }]),
        provideHttpClient(),
        { provide: CLOSE_PROGRAM, useValue: { open: () => undefined } },
        { provide: HttpBackend, useValue: { handle: (req: { url: string }) => of(new HttpResponse({ body: body(req.url) })) } },
        { provide: PermissionService, useValue: { employeeId: signal('sara'), has, hasAny: (ps: readonly string[]) => ps.some(has) } },
        { provide: NavBadgeService, useValue: { count: () => null } },
      ],
    });
    const harness = await RouterTestingHarness.create(url);
    return { harness, el: harness.fixture.nativeElement as HTMLElement };
  }
});

/** association_docs#270: the sponsors were a tab of «الكفالات», and its bare address was their menu's for who may read only the suppliers. */
describe('the bare address of «الكفالات»', () => {
  const SUPPLIERS = ['Inventory.Suppliers.View'];
  it.each([
    [SUPPLIERS, '/sponsorships', '/sponsors'],
    [SUPPLIERS, '/sponsorships?f.active=inactive&page=2', '/sponsors?f.active=inactive&page=2'],
    [SUPPLIERS, '/sponsorships?new=1', '/sponsors?new=1'],
    // A tab or a sponsorship that is not theirs is still refused.
    [SUPPLIERS, '/sponsorships?tab=payments', '/not-authorized'],
    [SUPPLIERS, '/sponsorships?open=s1', '/not-authorized'],
    [['Beneficiaries.Sponsorships.View'], '/sponsorships', '/sponsorships'],
    [[...SUPPLIERS, 'Beneficiaries.Sponsorships.View'], '/sponsorships', '/sponsorships'],
    [['Beneficiaries.Sponsorships.Settings'], '/sponsorships', '/sponsorships'],
    [['HR.Employees.View'], '/sponsorships', '/not-authorized'],
  ])('with %s, %s opens %s', async (held, from, to) => {
    const has = (p: string) => (held as readonly string[]).includes(p);
    // The routes as they are, without what they show.
    const guarded = hubRoutes().filter((r) => ['sponsorships', 'sponsors'].includes(r.path!)).map((r): Route => ({ path: r.path, pathMatch: r.pathMatch, canMatch: r.canMatch, children: [] }));
    TestBed.configureTestingModule({
      providers: [provideRouter([...LEGACY_ROUTES, ...guarded, { path: 'not-authorized', children: [] }]), { provide: PermissionService, useValue: { has, hasAny: (ps: readonly string[]) => ps.some(has) } }],
    });
    await TestBed.inject(Router).navigateByUrl(from);
    expect(TestBed.inject(Router).url).toBe(to);
    TestBed.resetTestingModule();
  });
});

/** association_docs#183: a role has a page, and its list opens it at the side. */
describe('a role\'s page', () => {
  const route = () => detailRoutes().find((r) => r.matcher?.(['roles', ID].map((x) => new UrlSegment(x, {})), {} as never, {} as never));

  it.each([
    [['Identity.Roles.View'], true],
    [['HR.Employees.View', 'HR.Employees.AssignRoles'], false],
  ])('/roles/<guid> with %s: %s', (held, opens) => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)) } }],
    });
    const result = TestBed.runInInjectionContext(() => (route()!.canMatch![0] as (r: Route, s: UrlSegment[]) => unknown)(route()!, []));
    expect(result === true).toBe(opens);
    TestBed.resetTestingModule();
  });

  it('the list and the page open their windows at the side', () => {
    const list = hubRoutes().find((r) => r.path === 'roles');
    for (const r of [list, route()]) expect(r?.providers).toContainEqual({ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' });
  });
});

/** association_docs#162: the tab «صلاحيات الموظف» is gone; «الصلاحيات الخاصة» inside «ملف الموظف» stays. */
describe('«الموظفون» without the permissions tab', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('the list and the profile bring the exceptions of a person', async () => {
    const segments = ['employees', ID].map((p) => new UrlSegment(p, {}));
    const profile = detailRoutes().find((r) => r.matcher?.(segments, {} as never, {} as never));
    const list = hubRoutes().find((r) => r.path === 'employees');
    for (const data of [list?.data, profile?.data]) expect(await (data as unknown as EmployeeRecordRouteData).overrides()).toBe(EmployeeExceptions);
  });

  it.each(['/permissions', '/employees?tab=permissions'])('%s opens the employees list, with no tab strip', async (from) => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([...LEGACY_ROUTES, ...hubRoutes()]),
        provideHttpClient(),
        { provide: CLOSE_PROGRAM, useValue: { open: () => undefined } },
        { provide: HttpBackend, useValue: { handle: () => of(new HttpResponse({ body: [] })) } },
        { provide: PermissionService, useValue: { employeeId: signal('sara'), has: () => true, hasAny: () => true } },
        { provide: NavBadgeService, useValue: { count: () => null } },
      ],
    });
    const harness = await RouterTestingHarness.create(from);
    const el = harness.fixture.nativeElement as HTMLElement;
    await vi.waitFor(
      () => {
        harness.detectChanges();
        expect(TestBed.inject(Router).url.split('?')[0]).toBe('/employees');
        expect(el.querySelector('app-employees-list-page')).not.toBeNull();
      },
      { timeout: 4000, interval: 20 },
    );
    expect(el.querySelector('[role="tab"]')).toBeNull();
  });
});

/** association_docs#88, through the real redirects and pages: no window is centred, and an old address opens its screen. */
describe('the kitchen routes', () => {
  beforeEach(() => {
    localStorage.clear();
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  });
  afterEach(() => TestBed.resetTestingModule());

  it('windows open at the side on the five pages and every kitchen record\'s page', () => {
    const pages = hubRoutes().filter((r) => /^kitchen(\/|$)/.test(r.path!));
    expect(pages.map((r) => [r.path, side(r)])).toEqual([
      ['kitchen', true],
      ['kitchen/production', true],
      ['kitchen/supply', true],
      ['kitchen/meals', true],
      ['kitchen/setup', true],
    ]);
    const records = ['kitchen/lines', 'kitchen/masters/meals', 'kitchen/recipe-versions', 'kitchen/meal-batches', 'kitchen/meal-distributions', 'kitchen/supply/purchase-orders'];
    expect(records.filter((prefix) => !side(recordRoute(prefix)))).toEqual([]);
  });

  it.each([
    ['/kitchen/production?tab=lines&new=1', 'بند إنتاج جديد'],
    ['/kitchen/production?tab=meals&new=1', 'وجبة جديدة'],
    ['/kitchen/supply?tab=returns&part=write-offs&new=1', 'صادر جديد'],
    ['/kitchen/meals?tab=distributions&new=1', 'صرف وجبات'],
    ['/kitchen/meals?tab=waste&new=1', 'هدر وجبات'],
  ])('%s: the create window is the side window', async (url, title) => {
    const { harness, el } = await start(url);
    await vi.waitFor(
      () => {
        harness.detectChanges();
        expect(el.querySelector('[role="dialog"]')?.textContent).toContain(title);
      },
      { timeout: 4000, interval: 20 },
    );
    expect(el.querySelector('[role="dialog"]')!.closest('.ams-drawer, ams-drawer')).not.toBeNull();
    expect(el.querySelector('.ams-dialog')).toBeNull();
  });

  it.each([
    ['/kitchen/setup?tab=meals', '/kitchen/production?tab=meals', 'app-kitchen-meals-list'],
    ['/kitchen/recipes', '/kitchen/production?tab=meals', 'app-kitchen-meals-list'],
    ['/kitchen/production?tab=runs', '/kitchen/production?tab=lines&part=runs', 'app-kitchen-production-lines-list'],
    ['/kitchen/store', '/kitchen/supply?tab=store', 'app-kitchen-kitchen-store-tab'],
    ['/kitchen/supply?tab=material-requests', '/kitchen/supply?tab=material-requests', 'app-kitchen-material-requests-list'],
    ['/kitchen/deliveries', '/kitchen/supply?tab=material-requests&part=transfers', 'app-kitchen-kitchen-transfers-list'],
    ['/kitchen/supply?tab=returns&part=write-offs', '/kitchen/supply?tab=returns&part=write-offs', 'app-kitchen-material-out-list'],
    ['/kitchen/returns', '/kitchen/supply?tab=returns&part=returns', 'app-kitchen-material-out-list'],
  ])('%s opens %s on the screen it named', async (from, to, screen) => {
    const { harness, el } = await start(from);
    await vi.waitFor(
      () => {
        harness.detectChanges();
        expect(TestBed.inject(Router).url).toBe(to);
        expect(el.querySelector(screen)).not.toBeNull();
      },
      { timeout: 4000, interval: 20 },
    );
  });

  /** An API with nothing in it: a list, but these two answer with an object. */
  const emptyAnswer = (url: string): unknown => {
    if (url.endsWith('/facets')) return { facets: { status: {} } };
    return url.endsWith('/api/kitchen/store') ? { items: [] } : [];
  };

  async function start(url: string) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([...LEGACY_ROUTES, ...hubRoutes()]),
        provideHttpClient(),
        { provide: CLOSE_PROGRAM, useValue: { open: () => undefined } },
        { provide: HttpBackend, useValue: { handle: (req: { url: string }) => of(new HttpResponse({ body: emptyAnswer(req.url) })) } },
        { provide: PermissionService, useValue: { employeeId: signal('sara'), has: () => true, hasAny: () => true } },
        { provide: NavBadgeService, useValue: { count: () => null } },
      ],
    });
    const harness = await RouterTestingHarness.create(url);
    return { harness, el: harness.routeNativeElement!.parentElement! };
  }
});

/** association_docs#234, through the real redirects and pages. */
describe('the inventory routes', () => {
  beforeEach(() => {
    localStorage.clear();
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  });
  afterEach(() => TestBed.resetTestingModule());

  /** An API with nothing in it: lists, but the person's warehouses are an object. */
  const empty = (url: string): unknown => {
    if (url.startsWith('/api/inventory/warehouses/mine')) {
      return { hasAll: true, canOperateAll: true, warehouses: [{ id: 'w1', code: 'WH1', nameAr: 'المخزن الرئيسي', isActive: true, canOperate: true, isKitchenStore: false }] };
    }
    if (/\/(lendable-units|retirement-requests)\/[^/]+$/.test(url)) return null; // one record, not a list
    return /reports\/stock-(balance|ledger)/.test(url) ? { rows: [] } : [];
  };

  it.each([
    ['/inventory/lending', 'app-lending-now'],
    ['/inventory/lending?tab=dash', 'app-lending-now'],
    ['/inventory/lending?tab=lendings', 'app-lending-lendings'],
    ['/inventory/lending?tab=units', 'app-lending-units'],
    ['/inventory/lending?tab=retirement', 'app-lending-retirement'],
    ['/inventory/lending/devices/0193a000-0000-7000-8000-000000000001', 'app-device-page'],
    ['/inventory/lending/retirement/0193a000-0000-7000-8000-000000000001', 'app-retirement-page'],
  ])('tickets 243 and 245: %s opens %s', async (url, screen) => {
    const { harness, el } = await start(url);
    await vi.waitFor(
      () => {
        harness.detectChanges();
        expect(el.querySelector(screen)).not.toBeNull();
      },
      { timeout: 6000, interval: 20 },
    );
  });

  it.each([
    ['who writes entries', ['Inventory.StockEntries.View', 'Inventory.StockEntries.Create'], ['استلام', 'صرف', 'تحويل']],
    [
      'who also opens balances and counts',
      ['StockEntries', 'StockCounts', 'OpeningBalances'].flatMap((e) => [`Inventory.${e}.View`, `Inventory.${e}.Create`]),
      ['رصيد أول المدة', 'استلام', 'صرف', 'تحويل', 'تسوية'],
    ],
    ['who only reads', ['Inventory.StockEntries.View'], []],
  ])('«مستند جديد» lists only the types the reader may create: %s', async (_name, held, types) => {
    const { harness, el } = await start('/inventory/documents', held);
    await vi.waitFor(
      () => {
        harness.detectChanges();
        expect(el.querySelector('[data-testid="docs-search"]')).not.toBeNull();
      },
      { timeout: 6000, interval: 20 },
    );
    const menu = [...el.querySelectorAll('ams-menu-button')].find((m) => m.textContent!.includes('مستند جديد'));
    expect([...(menu?.querySelectorAll('[data-action-id] b') ?? [])].map((b) => b.textContent)).toEqual(types);
  });

  it('windows open at the side on the eight pages and every record\'s page', () => {
    const pages = hubRoutes().filter((r) => /^(inventory|suppliers)(\/|$)/.test(r.path!));
    expect(pages.map((r) => [r.path, side(r)])).toEqual([
      ['inventory', true],
      ['inventory/documents', true],
      ['inventory/ledger', true],
      ['inventory/purchase-orders', true],
      ['inventory/lending', true],
      ['inventory/items', true],
      ['suppliers', true],
      ['inventory/setup', true],
    ]);
    const records = ['inventory/purchase-orders', 'suppliers', 'inventory/warehouses', 'inventory/items', 'inventory/documents', 'inventory/lending', 'inventory/lending/devices', 'inventory/lending/retirement'];
    expect(records.filter((prefix) => !side(recordRoute(prefix)))).toEqual([]);
    expect(side(detailRoutes().find((r) => r.path === 'inventory/documents/new'))).toBe(true);
  });

  it.each([
    ['/inventory/documents?tab=si&new=1&type=StockIssue', null],
    ['/inventory/purchase-orders?tab=purchase-orders&new=1', null],
    ['/inventory/lending?tab=lendings&new=1', null],
    ['/inventory/items?new=1', null],
    ['/suppliers', 'مورد جديد'],
    ['/inventory/setup?tab=warehouses', 'مخزن جديد'],
    ['/inventory/setup?tab=categories', 'فئة جديدة'],
    ['/inventory/setup?tab=groups', 'قسم جديد'],
    ['/inventory/setup?tab=attributes', 'سمة جديدة'],
    ['/inventory/setup?tab=uoms', 'وحدة جديدة'],
    ['/inventory/setup?tab=supplier-types', 'نوع جديد'],
  ])('%s: the window that creates one (%s) is the side window', async (url, press) => {
    const { harness, el } = await start(url);
    const until = (check: () => void) =>
      vi.waitFor(
        () => {
          harness.detectChanges();
          check();
        },
        { timeout: 6000, interval: 20 },
      );
    if (press) {
      const button = () => [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === press);
      await until(() => expect(button()).toBeDefined());
      button()!.click();
    }
    await until(() => expect(el.querySelector('[role="dialog"]')).not.toBeNull());
    expect(el.querySelector('[role="dialog"]')!.closest('.ams-drawer, ams-drawer')).not.toBeNull();
    expect(el.querySelector('.ams-dialog')).toBeNull();
  });

  /** The API's warehouses: without `kind` only the main ones (`GetWarehouses.cs`). */
  const warehouses = (url: string): unknown => {
    const at = new URL(url, 'http://x');
    if (at.pathname !== '/api/inventory/warehouses') return empty(url);
    const row = { code: 'WH', warehouseType: 'Main', address: null, notes: null, isActive: true, requireReceiving: false, categoryId: 'c1', categoryNameAr: 'عام' };
    const main = [{ ...row, id: '0193a000-0000-7000-8000-000000000001', nameAr: 'المخزن الرئيسي', isKitchenStore: false, outsideMainStock: false }];
    const others = [
      { ...row, id: '0193a000-0000-7000-8000-000000000002', nameAr: 'مخزن المطبخ', isKitchenStore: true, outsideMainStock: false },
      { ...row, id: '0193a000-0000-7000-8000-000000000003', nameAr: 'مخزن العهد', isKitchenStore: false, outsideMainStock: true },
    ];
    return at.searchParams.get('kind') === 'All' ? [...main, ...others] : main;
  };

  it.each([
    ['0193a000-0000-7000-8000-000000000001', 'المخزن الرئيسي'],
    ['0193a000-0000-7000-8000-000000000002', 'مخزن المطبخ'],
    ['0193a000-0000-7000-8000-000000000003', 'مخزن العهد'],
  ])('a warehouse of any kind opens by its address: %s is %s', async (id, name) => {
    const { harness, el } = await start(`/inventory/warehouses/${id}`, ['Inventory.Warehouses.View'], warehouses);
    await vi.waitFor(
      () => {
        harness.detectChanges();
        expect(el.querySelector('[data-testid="detail-number"]')?.textContent).toBe(name);
        expect(el.querySelector('app-warehouse-drawer')).not.toBeNull();
      },
      { timeout: 4000, interval: 20 },
    );
  });

  describe('«دفتر حركة المخزون», a page of the menu', () => {
    const openLedger = async (url: string, held: readonly string[] | null = null) => {
      const asked: URL[] = [];
      const { harness, el } = await start(url, held, (at) => {
        asked.push(new URL(at, 'http://x'));
        return at.includes('/reports/stock-ledger') ? { rows: [], totalCount: 100 } : empty(at);
      });
      const reports = () => asked.filter((u) => u.pathname.startsWith('/api/inventory/reports/'));
      await vi.waitFor(
        () => {
          harness.detectChanges();
          expect(reports()).not.toEqual([]);
          expect(el.querySelector('[data-testid="report-view"]')).not.toBeNull();
        },
        { timeout: 6000, interval: 20 },
      );
      const titles = [...el.querySelectorAll('h1, h2')].filter((h) => h.textContent!.trim() === 'دفتر حركة المخزون').map((h) => h.tagName);
      return { el, reports, titles, paths: new Set(reports().map((u) => u.pathname)) };
    };

    it.each([
      ['/inventory/ledger', ['Inventory.Reports.View']],
      ['/inventory/ledger', ['Inventory.Transactions.View']],
      ['/inventory/ledger?r=stock-balance', ['Inventory.Reports.View']],
    ])('%s asks for the ledger and no other report, for a holder of %j', async (url, held) => {
      const { el, paths } = await openLedger(url, held);
      expect([...paths]).toEqual(['/api/inventory/reports/stock-ledger']);
      expect(el.querySelector('[data-report-view]')!.getAttribute('data-report-view')).toBe('stock-ledger');
    });

    it('is refused to who holds neither permission', async () => {
      await start('/inventory/ledger', ['Inventory.Stock.View']);
      expect(TestBed.inject(Router).url).toBe('/not-authorized');
    });

    it('has its title once, as the page\'s, with its line, and no way back to «التقارير»', async () => {
      const { el, titles } = await openLedger('/inventory/ledger');
      expect(titles).toEqual(['H1']);
      expect(el.querySelectorAll('h1').length).toBe(1);
      expect(el.textContent!.split('كل حركة واردة أو صادرة على الأصناف، مع الرصيد بعدها.').length).toBe(2);
      expect(el.querySelector('nav[aria-label="مسار التنقل"]')).toBeNull();
      expect(el.querySelector('a[href^="/reports"]')).toBeNull();
    });

    it('takes its filters, sort and page from the address, as the report does', async () => {
      const { reports } = await openLedger('/inventory/ledger?f.voucherType=StockTransfer&sort=-date&page=2&pageSize=20');
      expect(Object.fromEntries(reports()[0].searchParams)).toMatchObject({ voucherType: 'StockTransfer', sort: '-date', page: '1', pageSize: '20' });
    });

    it('the report under «التقارير» keeps its address and its way back', async () => {
      const { el, titles, paths } = await openLedger('/reports?m=inventory&r=stock-ledger');
      expect([...paths]).toEqual(['/api/inventory/reports/stock-ledger']);
      expect(titles).toEqual(['H2']);
      expect(el.querySelector('nav[aria-label="مسار التنقل"] a')!.getAttribute('href')).toBe('/reports');
    });
  });

  const REPORT = 'app-inventory-reports-page';
  it.each([
    [['Inventory.Stock.View'], '/inventory/stock', '/reports?m=inventory&r=stock-balance', REPORT],
    // The bare address opened the first tab the person could, so it opens the report that is theirs.
    [['Inventory.Transactions.View'], '/inventory/stock', '/reports?m=inventory&r=stock-ledger', REPORT],
    [['Inventory.Transactions.View'], '/inventory/stock?tab=ledger', '/reports?m=inventory&r=stock-ledger', REPORT],
    [null, '/inventory/items?tab=attributes', '/inventory/setup?tab=attributes', 'app-item-attributes-tab'],
    [null, '/inventory/items?tab=groups', '/inventory/setup?tab=groups', 'app-item-groups-tab'],
    [null, '/inventory/items?tab=uoms', '/inventory/setup?tab=uoms', 'app-uoms-tab'],
    [null, '/suppliers?tab=types', '/inventory/setup?tab=supplier-types', 'app-supplier-types-tab'],
    [null, '/suppliers?tab=catalogue', '/inventory/items', 'app-items-list'],
    [null, '/inventory/warehouses', '/inventory/setup?tab=warehouses', 'app-warehouses-list-page'],
  ] as const)('a holder of %j: %s opens %s on the screen it named', async (held, from, to, screen) => {
    const { harness, el } = await start(from, held);
    await vi.waitFor(
      () => {
        harness.detectChanges();
        // The report writes its page size in the address.
        expect(TestBed.inject(Router).url.replace(/&pageSize=\d+/, '')).toBe(to);
        expect(el.querySelector(screen)).not.toBeNull();
      },
      { timeout: 4000, interval: 20 },
    );
    expect(el.textContent).not.toContain('لمن يملك صلاحية عرضه');
  });

  async function start(url: string, held: readonly string[] | null = null, body: (url: string) => unknown = empty) {
    const has = (p: string) => held === null || held.includes(p);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([...LEGACY_ROUTES, ...detailRoutes(), ...hubRoutes(), { path: 'not-authorized', children: [] }]),
        provideHttpClient(),
        { provide: CLOSE_PROGRAM, useValue: { open: () => undefined } },
        { provide: HttpBackend, useValue: { handle: (req: HttpRequest<unknown>) => of(new HttpResponse({ body: body(req.urlWithParams) })) } },
        { provide: RECORD_WINDOW, useValue: { open: () => undefined } },
        { provide: PURCHASE_ORDER_WINDOW, useValue: { open: () => undefined, buy: () => undefined } },
        { provide: PermissionService, useValue: { employeeId: signal('sara'), has, hasAny: (ps: readonly string[]) => ps.some(has) } },
        { provide: NavBadgeService, useValue: { count: () => null } },
      ],
    });
    const harness = await RouterTestingHarness.create(url);
    return { harness, el: harness.fixture.nativeElement as HTMLElement };
  }
});

/** «التقارير» through its real route: the hub, the three registries and the catalog together. */
describe('/reports', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => TestBed.resetTestingModule());

  const reportsRoute = (): Route => hubRoutes().find((r) => r.path === 'reports')!;

  const reload = vi.fn();

  const start = async (url: string, held: readonly string[], route = reportsRoute()) => {
    const has = (p: string) => held.includes(p);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([route]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PermissionService, useValue: { employeeId: signal('sara'), has, hasAny: (ps: readonly string[]) => ps.some(has) } },
        { provide: NavBadgeService, useValue: { count: () => null } },
        { provide: PAGE_RELOAD, useValue: reload },
      ],
    });
    const harness = await RouterTestingHarness.create(url);
    const el = harness.routeNativeElement!.parentElement!;
    const shown = (selector: string) =>
      vi.waitFor(
        () => {
          harness.detectChanges();
          expect(el.querySelector(selector)).not.toBeNull();
        },
        { timeout: 20000, interval: 20 },
      );
    return { harness, el, shown };
  };

  const open = async (url: string, held: readonly string[]) => {
    const { harness, el, shown } = await start(url, held);
    await shown('[data-catalog-ready]');
    harness.detectChanges();
    return {
      buttons: [...el.querySelectorAll('[data-side-tab]')].map((b) => b.getAttribute('data-tab-id')),
      groups: [...el.querySelectorAll('.rcat__group')].map((g) => g.textContent!.trim()),
      cards: [...el.querySelectorAll('.rcat__card')].map((c) => c.getAttribute('data-report')),
    };
  };

  it('lists the inventory groups in order, without the reports the caller may not run', async () => {
    const all = await open('/reports', ['Inventory.Reports.View', 'Inventory.Lending.View', 'Finance.Reports.View']);
    expect(all.buttons).toEqual(['inventory', 'finance']);
    expect(all.groups).toEqual(['الأرصدة والحركة', 'الوارد والمصروف', 'الإعارة والأجهزة']);
    TestBed.resetTestingModule();
    const some = await open('/reports', ['Inventory.Reports.View']);
    expect(some.groups).toEqual(['الأرصدة والحركة', 'الوارد والمصروف']);
    expect(some.cards).toEqual(['stock-balance', 'stock-ledger', 'low-stock', 'issues-by-family', 'receipts-by-supplier']);
  });

  it.each([
    [['Inventory.Stock.View'], ['stock-balance', 'low-stock']],
    [['Inventory.Transactions.View'], ['stock-ledger']],
    // «أمين المخزن»: balances, movements and low stock, and the lending reports by their own permission.
    [['Inventory.Stock.View', 'Inventory.Transactions.View', 'Inventory.Lending.View'], ['stock-balance', 'stock-ledger', 'low-stock', 'lendings', 'lending-utilisation', 'lending-by-donor', 'retirements']],
  ])('ticket 234: a holder of %j finds these inventory reports and no other: %j', async (held, reports) => {
    expect((await open('/reports?m=inventory', held)).cards).toEqual(reports);
  });

  it('lists the kitchen groups in order, the summary first and the line card last under «الإنتاج», only for a caller who can open it', async () => {
    const all = await open('/reports?m=kitchen', ['Kitchen.Reports.View', 'Kitchen.Production.View']);
    expect(all.groups).toEqual(['الملخص', 'الإنتاج', 'الوجبات', 'المواد والمخزن']);
    expect(all.cards.slice(0, 8)).toEqual(['overview', 'production-cost', 'materials', 'production-time', 'cost-per-serving', 'extras', 'line-card', 'distribution']);
    TestBed.resetTestingModule();
    expect((await open('/reports?m=kitchen', ['Kitchen.Reports.View'])).cards).not.toContain('line-card');
  });

  it.each([
    [['Kitchen.Dashboard.View'], true, false],
    [['Kitchen.Production.View'], true, false],
    [['Kitchen.Dashboard.View', 'Kitchen.Production.View'], true, false],
    [['Kitchen.Reports.View'], false, true],
    [['Kitchen.Reports.View', 'Kitchen.Dashboard.View'], true, true],
    [['Kitchen.Reports.View', 'Kitchen.Production.View'], true, true],
  ])('a holder of %j sees the summary: %s, the other kitchen reports: %s', async (held, summary, others) => {
    const { buttons, cards } = await open('/reports?m=kitchen', held);
    expect(buttons.length === 0 || buttons.join() === 'kitchen').toBe(true);
    expect(cards.includes('overview')).toBe(summary);
    expect(cards.filter((c) => c !== 'overview').length > 0).toBe(others);
  });

  it('the bare «التقارير» opens on the kitchen for who holds nothing else there', async () => {
    expect((await open('/reports', ['Kitchen.Dashboard.View'])).cards).toEqual(['overview']);
  });

  it('keeps the finance groups in their own order', async () => {
    const { groups } = await open('/reports?m=finance', ['Finance.Reports.View', 'Finance.Loans.View']);
    expect(groups).toEqual(['الصناديق والحسابات', 'الإيرادات والمصروفات', 'الكفلاء والمستفيدون', 'القرض الحسن']);
  });

  it('a pinned report shows only to a caller who may run it, by the same check that lists its card', async () => {
    const pinned = async (held: readonly string[]) => {
      const { harness, el, shown } = await start('/reports', held);
      await shown('[data-catalog-ready]');
      const reportPins = ['finance:loan-fund', 'kitchen:line-card', 'finance:register', 'finance:no-such-report'];
      TestBed.inject(HttpTestingController).expectOne('/api/employees/me/preferences').flush({ menuPins: [], createPins: [], reportPins });
      harness.detectChanges();
      return [...el.querySelectorAll('[data-pinned-report]')].map((c) => c.getAttribute('data-pinned-report'));
    };
    expect(await pinned(['Finance.Reports.View'])).toEqual(['finance:register']);
    TestBed.resetTestingModule();
    localStorage.clear();
    expect(await pinned(['Finance.Reports.View', 'Finance.Loans.View', 'Kitchen.Reports.View', 'Kitchen.Production.View'])).toEqual([
      'finance:loan-fund',
      'kitchen:line-card',
      'finance:register',
    ]);
  });

  it("every report's pin id is its own, and all of them fit the server's list (50 ids of 64 characters)", async () => {
    const { sideEntries, sideLinks } = reportsRoute().data as HubRouteData;
    const ids: string[] = [];
    for (const [module, load] of Object.entries(sideEntries!)) ids.push(...(await load()).map((e) => `${module}:${e.key}`));
    for (const [module, links] of Object.entries(sideLinks!)) ids.push(...links.map((l) => `${module}:${l.id}`));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeLessThanOrEqual(50);
    expect(ids.filter((id) => id.length > 64)).toEqual([]);
  });

  it('a registry that fails to load says so, and «إعادة المحاولة» reloads the page', async () => {
    const route = reportsRoute();
    const kitchen = () => Promise.reject(new Error('offline'));
    const { el, shown } = await start('/reports', ['Inventory.Reports.View', 'Kitchen.Reports.View'], {
      ...route,
      data: { ...route.data, sideEntries: { ...(route.data as HubRouteData).sideEntries, kitchen } },
    });

    await shown('ams-load-error');
    expect(el.querySelector('ams-load-error')!.textContent).toContain('تعذّر تحميل قائمة التقارير.');
    expect(el.querySelector('ams-loading')).toBeNull();
    expect(el.querySelector('[data-side-tab]')).toBeNull();
    expect(el.querySelector('[data-catalog-ready]')).toBeNull();

    expect(reload).not.toHaveBeenCalled();
    el.querySelector<HTMLButtonElement>('ams-load-error button')!.click();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
