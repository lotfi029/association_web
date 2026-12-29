import { InteractivityChecker } from '@angular/cdk/a11y';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { PermissionService } from '@core/permissions/permission.service';
// The page's own chunks, loaded with this file: a test then times no download.
import '@features/employees/list/employees-list';
import '@features/employees/profile/employee-profile-page';
import '@features/permissions/exceptions/employee-exceptions';
import type { PermissionSource } from '@features/permissions/models/permission.model';
import { detailRoutes, hubRoutes } from './app.pages';

const MONA = '0193a000-0000-7000-8000-000000000001';

const entry = (permission: string, labelAr: string, impliedBy: string | null = null) => {
  const [module, entity, action] = permission.split('.');
  return { permission, module, entity, action, labelAr, isDangerous: false, impliedBy };
};
/** Alphabetical, as the API sends it. Closing needs managing, which needs viewing. */
const CATALOG = [
  entry('Finance.Funds.Close', 'إغلاق الصناديق', 'Finance.Funds.Manage'),
  entry('Finance.Funds.Manage', 'إدارة الصناديق', 'Finance.Funds.View'),
  entry('Finance.Funds.View', 'عرض الصناديق'),
  entry('HR.Employees.View', 'عرض الموظفين'),
  entry('Inventory.Beneficiaries.View', 'عرض الأسر'),
  entry('Inventory.Stock.View', 'عرض الأرصدة'),
];

type Over = Partial<PermissionSource>;
const role = (...names: string[]): Over => ({ isGranted: true, grantingRoles: names.map((_, i) => `Role${i}`), grantingRoleNamesAr: names });
const given = (over: Over = {}): Over => ({ isGranted: true, overrideState: 'Granted', reason: 'تغطية إجازة', madeByNameAr: 'سارة محمود', ...over });
const denied = (over: Over = {}): Over => ({ overrideState: 'Denied', reason: 'بطلب المدير', madeByNameAr: 'سارة محمود', ...over });
/** The rest of the catalog is not held. In an order of its own, as the API sends it. */
const mapOf = (over: Record<string, Over>): PermissionSource[] =>
  [...CATALOG].reverse().map(({ permission }) => ({
    permission,
    isGranted: false,
    overrideState: 'Inherited',
    grantingRoles: [],
    grantingRoleNamesAr: [],
    expiresAt: null,
    isLapsed: false,
    reason: null,
    madeByNameAr: null,
    ...over[permission],
  }));

const HR = ['HR.Employees.View', 'HR.Employees.AssignRoles', 'Identity.Roles.View'];
const ADMIN = [...HR, 'HR.Employees.AssignPermissions', 'Identity.Roles.AssignPermissions'];
const WINDOW = `/employees?open=${MONA}`;
const PAGE = `/employees/${MONA}`;
const ACCOUNTANT = { id: 'r1', name: 'Accountant', nameAr: 'محاسب', description: null, isSystemRole: true, mayGive: true };
const LINK = 'عرضها كلها';
const TITLE = 'كل ما يستطيع فعله';

/** A person through the app's own routes. A number for `server.map` is a failed read. */
async function open(over: Record<string, Over>, { held = ADMIN, url = WINDOW, access = true, roles = [] as object[] } = {}) {
  const server: { map: PermissionSource[] | number } = { map: mapOf(over) };
  // jsdom lays nothing out, so the focus trap is told what can take the focus.
  const focusable = (el: HTMLElement): boolean => !(el as HTMLButtonElement).disabled && el.tabIndex >= 0;
  TestBed.configureTestingModule({
    providers: [
      provideRouter([...detailRoutes(), ...hubRoutes()]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: PermissionService, useValue: { employeeId: signal('me'), has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)) } },
      { provide: NavBadgeService, useValue: { count: () => null } },
      { provide: InteractivityChecker, useValue: { isFocusable: focusable, isTabbable: focusable, isVisible: () => true, isDisabled: () => false } },
    ],
  });
  const harness = await RouterTestingHarness.create(url);
  const http = TestBed.inject(HttpTestingController);
  const root = harness.fixture.nativeElement as HTMLElement;
  const reads: string[] = [];
  const answer = (path: string): unknown => {
    if (path === '/api/employees') return { items: [], totalCount: 0 };
    if (path === '/api/permissions/catalog') return CATALOG;
    if (path.endsWith('/roles')) return roles;
    if (path.endsWith('/effect')) return { isHeld: true, permissions: [] };
    const [, id, rest] = /^\/api\/employees\/([^/]+)(\/permissions\/map)?$/.exec(path) ?? [];
    if (!id) return [];
    if (rest) return typeof server.map === 'number' ? server.map : { employeeId: id, permissions: server.map };
    return {
      id,
      employeeNumber: 'EMP_0004',
      firstNameAr: 'منى',
      lastNameAr: 'السيد',
      nationalId: '27205212310028',
      email: null,
      phoneNumber: null,
      departmentId: 'd1',
      departmentNameAr: 'الحسابات',
      hireDate: '2021-02-01',
      dateOfBirth: '1972-05-21',
      terminationDate: null,
      employmentStatus: 'Active',
      hasSystemAccess: access,
      mustChangePassword: false,
      notes: null,
      lockoutEnd: null,
      address: null,
      mayManage: true,
      canHoldRoles: true,
    };
  };
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 6; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
      for (const r of http.match((q) => q.method === 'GET')) {
        reads.push(r.request.url);
        if (r.cancelled) continue;
        const body = answer(r.request.url);
        if (typeof body === 'number') r.flush({ type: 'x', title: 'X.Down', status: body, detail: 'الخدمة متوقفة الآن.' }, { status: body, statusText: 'x' });
        else r.flush(body as object);
      }
    }
    harness.detectChanges();
  };
  /** What is read: the pieces of text with a space between them. */
  const words = (n: Node): string[] => (n.nodeType === Node.TEXT_NODE ? [n.textContent ?? ''] : [...n.childNodes].flatMap(words));
  const clean = (e: Element | null | undefined): string => (e ? words(e) : []).join(' ').replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  const nameOf = (b: Element): string => b.getAttribute('aria-label') ?? clean(b);
  /** Those in sight: a step hides the file under it. */
  const buttons = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('button')].filter((b) => !b.closest('[hidden]'));
  const until = (met: () => void): Promise<void> =>
    vi.waitFor(
      async () => {
        await settle();
        met();
      },
      { timeout: 8000, interval: 20 },
    );
  /** As a browser does it: the pressed button has the focus, then it acts. A screen's own chunk may still be on its way. */
  const press = async (name: string): Promise<HTMLElement> => {
    let found: HTMLElement | undefined;
    await until(() => {
      found = buttons().filter((b) => nameOf(b) === name).at(-1);
      if (!found) throw new Error(`no button «${name}» among ${buttons().map(nameOf).join(' | ')}`);
    });
    found!.focus();
    found!.click();
    await settle();
    return found!;
  };
  const view = (): HTMLElement | null => root.querySelector<HTMLElement>('[data-testid="employee-everything"]');
  return {
    server,
    http,
    root,
    reads,
    until,
    press,
    clean,
    view,
    text: () => clean(view()),
    names: () => buttons().map(nameOf),
    windows: () => [...root.querySelectorAll<HTMLElement>('[role="dialog"]')],
    tab: () => clean(root.querySelector('[role="tab"][aria-selected="true"]')),
    /** Each module with its count, then its rows. */
    modules: () => [...(view()?.querySelectorAll('[data-testid="everything-module"]') ?? [])].map((m) => [clean(m.querySelector('h3')), ...[...m.querySelectorAll('li')].map(clean)]),
    search: async (value: string): Promise<void> => {
      const field = view()!.querySelector<HTMLInputElement>('input')!;
      field.value = value;
      field.dispatchEvent(new Event('input'));
      await settle();
    },
  };
}

/** Opened from «الصلاحيات الخاصة», and read. */
async function openAll(...args: Parameters<typeof open>) {
  const o = await open(...args);
  await o.press('الصلاحيات الخاصة');
  await o.press(LINK);
  await o.until(() => expect(o.modules().length).toBeGreaterThan(0));
  return o;
}

/** association_docs#181. */
describe('«كل ما يستطيع فعله» of a person', () => {
  beforeEach(() => {
    localStorage.clear();
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  });
  afterEach(() => TestBed.resetTestingModule());

  it('lists by module what the person can do, with the Arabic names of the roles or «استثناء»', async () => {
    const o = await openAll({ 'Finance.Funds.View': role('محاسب', 'مدير مالي'), 'HR.Employees.View': role('موظف'), 'Inventory.Stock.View': given() });
    expect(o.modules()).toEqual([
      ['الموارد البشرية 1', 'عرض الموظفين دور «موظف»'],
      ['المخزون 1', 'عرض الأرصدة استثناء'],
      ['الحسابات 1', 'عرض الصناديق دور «محاسب»، دور «مدير مالي»'],
    ]);
  });

  it('a permission that comes along with another one names that one', async () => {
    const o = await openAll({ 'Finance.Funds.Close': given(), 'Finance.Funds.Manage': { isGranted: true }, 'Finance.Funds.View': { isGranted: true } });
    expect(o.modules()).toEqual([
      ['الحسابات 3', 'إغلاق الصناديق استثناء', 'إدارة الصناديق تأتي مع «إغلاق الصناديق»', 'عرض الصناديق تأتي مع «إغلاق الصناديق»'],
    ]);
  });

  it('one from a role and from an exception names both; an exception that has ended counts for nothing', async () => {
    const o = await openAll({
      'Finance.Funds.View': { ...role('محاسب'), ...given() },
      'Inventory.Stock.View': given({ isGranted: false, isLapsed: true }),
      'HR.Employees.View': { ...denied({ isLapsed: true }), ...role('موظف') },
    });
    expect(o.modules()).toEqual([
      ['الموارد البشرية 1', 'عرض الموظفين دور «موظف»'],
      ['الحسابات 1', 'عرض الصناديق دور «محاسب»، استثناء'],
    ]);
    expect(o.view()!.querySelector('[data-testid="everything-denied"]')).toBeNull();
  });

  it('what is denied is at the top with what stops along with it, and is not in the list', async () => {
    const o = await openAll({
      'Finance.Funds.View': { ...role('محاسب'), ...denied(), isGranted: false },
      'Finance.Funds.Manage': { ...role('محاسب'), isGranted: false },
      'Inventory.Beneficiaries.View': denied(),
      'Inventory.Stock.View': role('أمين مخزن'),
    });
    const top = o.view()!.querySelector('[data-testid="everything-denied"]')!;
    expect(o.clean(top.querySelector('h3'))).toBe('ممنوع عنه وحده');
    expect([...top.querySelectorAll('li')].map(o.clean)).toEqual(['عرض الصناديق تتوقف معها: «إدارة الصناديق»', 'عرض الأسر']);
    const first = o.view()!.querySelector('[data-testid="everything-module"]')!;
    expect(top.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(o.modules()).toEqual([['المخزون 1', 'عرض الأرصدة دور «أمين مخزن»']]);
  });

  it('is searched as people write, with the count of each module; what is denied stays in sight', async () => {
    const o = await openAll({ 'Finance.Funds.Manage': role('محاسب'), 'Finance.Funds.View': role('محاسب'), 'Inventory.Stock.View': given(), 'Inventory.Beneficiaries.View': denied() });
    expect(o.text()).toContain('له 3 صلاحيات');
    await o.search('ادارة');
    expect(o.modules()).toEqual([['الحسابات 1', 'إدارة الصناديق دور «محاسب»']]);
    expect(o.view()!.querySelector('[data-testid="everything-denied"]')).not.toBeNull();
    await o.search('المخزون');
    expect(o.modules()).toEqual([['المخزون 1', 'عرض الأرصدة استثناء']]);
    await o.search('طائرة');
    expect(o.modules()).toEqual([]);
    expect(o.text()).toContain('لا شيء بهذا الاسم.');
    await o.search('');
    expect(o.modules()).toHaveLength(2);
  });

  it('says that nothing works until sign-in is granted, in the tab and in the list, and only to who has none', async () => {
    const map = { 'Finance.Funds.Manage': role('محاسب'), 'Finance.Funds.View': role('محاسب') };
    const without = await open(map, { access: false });
    await without.press('الصلاحيات الخاصة');
    await without.until(() => expect(without.clean(without.root.querySelector('[data-testid="exceptions-can"]'))).toBe('في أدواره واستثناءاته صلاحيتان، ولا تعمل ما دام بلا دخول. عرضها كلها'));
    await without.press(LINK);
    await without.until(() => expect(without.text()).toContain('بلا دخول: لا تعمل هذه الصلاحيات حتى يُمنح الدخول.'));
    expect(without.modules()).toHaveLength(1);
    TestBed.resetTestingModule();

    const signsIn = await open(map);
    await signsIn.press('الصلاحيات الخاصة');
    await signsIn.until(() => expect(signsIn.clean(signsIn.root.querySelector('[data-testid="exceptions-can"]'))).toBe('له صلاحيتان من أدواره واستثناءاته. عرضها كلها'));
    await signsIn.press(LINK);
    await signsIn.until(() => expect(signsIn.modules()).toHaveLength(1));
    expect(signsIn.text()).not.toContain('بلا دخول');
  });

  it('who may do nothing has no list to open', async () => {
    const o = await open({ 'Finance.Funds.View': denied() });
    await o.press('الصلاحيات الخاصة');
    await o.until(() => expect(o.clean(o.root.querySelector('[data-testid="exceptions-can"]'))).toBe('لا صلاحيات له في النظام الآن.'));
    expect(o.names()).not.toContain(LINK);
  });

  it('is not there, and nothing is asked, for who may not manage exceptions', async () => {
    for (const url of [`${WINDOW}`, `${PAGE}?tab=exceptions`]) {
      const o = await open({ 'Finance.Funds.View': role('محاسب') }, { held: HR, url });
      await o.press('الدخول والأدوار');
      expect(o.names()).not.toContain(LINK);
      expect(o.names()).not.toContain('الصلاحيات الخاصة');
      expect(o.reads.filter((r) => r.includes('permissions'))).toEqual([]);
      TestBed.resetTestingModule();
    }
  });

  it('takes the place of the file in the same window; «رجوع» and Escape come back to the tab and the link', async () => {
    const o = await openAll({ 'Finance.Funds.View': role('محاسب') });
    for (const leave of ['رجوع', 'Escape']) {
      expect(o.windows()).toHaveLength(1);
      expect(o.clean(o.windows()[0].querySelector('h2'))).toBe(TITLE);
      expect(o.clean(o.windows()[0].querySelector('.ams-drawer__meta'))).toBe('منى السيد');
      expect(o.windows()[0].contains(document.activeElement)).toBe(true);
      expect(o.clean(o.windows()[0].querySelector('.ams-drawer__foot'))).toBe('رجوع');
      if (leave === 'Escape') document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      else await o.press(leave);
      await o.until(() => expect(o.view()).toBeNull());
      expect(o.clean(o.windows()[0].querySelector('h2'))).toBe('منى السيد');
      expect(o.tab()).toBe('الصلاحيات الخاصة');
      expect(o.clean(document.activeElement)).toBe(LINK);
      if (leave === 'رجوع') {
        await o.press(LINK);
        await o.until(() => expect(o.modules()).toHaveLength(1));
      }
    }
  });

  it('opens from «الدخول والأدوار» as well, with the same line, and comes back to that tab and its link', async () => {
    const line = (o: Awaited<ReturnType<typeof open>>): string => o.clean(o.root.querySelector('[data-testid="exceptions-can"]'));
    const map = { 'Finance.Funds.Manage': role('محاسب'), 'Finance.Funds.View': role('محاسب') };
    const o = await open(map);
    await o.press('الدخول والأدوار');
    await o.until(() => expect(line(o)).toBe('له صلاحيتان من أدواره واستثناءاته. عرضها كلها'));
    await o.press(LINK);
    await o.until(() => expect(o.modules()).toHaveLength(1));
    expect(o.clean(o.windows()[0].querySelector('h2'))).toBe(TITLE);
    await o.press('رجوع');
    expect(o.tab()).toBe('الدخول والأدوار');
    expect(o.clean(document.activeElement)).toBe(LINK);
    TestBed.resetTestingModule();

    const page = await open(map, { url: `${PAGE}?tab=access`, access: false });
    await page.until(() => expect(line(page)).toBe('في أدواره واستثناءاته صلاحيتان، ولا تعمل ما دام بلا دخول. عرضها كلها'));
    await page.press(LINK);
    await page.until(() => expect(page.modules()).toHaveLength(1));
    await page.press('إغلاق');
    expect(page.tab()).toBe('الدخول والأدوار');
  });

  it('both tabs count anew after a role was removed', async () => {
    const line = (): string => o.clean([...o.root.querySelectorAll('[data-testid="exceptions-can"]')].find((e) => !e.closest('[hidden]')));
    const o = await open({ 'Finance.Funds.View': role('محاسب'), 'Inventory.Stock.View': given() }, { roles: [ACCOUNTANT] });
    await o.press('الصلاحيات الخاصة');
    await o.until(() => expect(line()).toContain('له صلاحيتان'));
    await o.press('الدخول والأدوار');
    await o.until(() => expect(line()).toContain('له صلاحيتان'));
    await o.press('إزالة دور محاسب');
    await o.press('إزالة الدور');
    o.server.map = mapOf({ 'Inventory.Stock.View': given() });
    o.http.expectOne((r) => r.method === 'DELETE').flush(null);
    await o.until(() => expect(line()).toContain('له صلاحية واحدة'));
    await o.press('الصلاحيات الخاصة');
    await o.until(() => expect(line()).toContain('له صلاحية واحدة'));
  });

  it('opens from the page of the person too, in a window at the side that closes to the page', async () => {
    const o = await openAll({ 'Finance.Funds.View': role('محاسب') }, { url: PAGE });
    expect(o.windows()).toHaveLength(1);
    expect(o.windows()[0].dataset['testid']).toBe('drawer-window');
    expect(o.clean(o.windows()[0].querySelector('h2'))).toBe(TITLE);
    expect(o.modules()).toEqual([['الحسابات 1', 'عرض الصناديق دور «محاسب»']]);
    expect(o.clean(o.windows()[0].querySelector('.ams-drawer__foot'))).toBe('إغلاق');
    await o.press('إغلاق');
    expect(o.windows()).toHaveLength(0);
    expect(o.tab()).toBe('الصلاحيات الخاصة');
  });

  it("a failed read shows the server's sentence and no list, and is asked again", async () => {
    const o = await open({ 'Finance.Funds.View': role('محاسب') });
    await o.press('الصلاحيات الخاصة');
    await o.until(() => expect(o.names()).toContain(LINK));
    const map = o.server.map;
    o.server.map = 500;
    await o.press(LINK);
    await o.until(() => expect(o.clean(o.view()?.querySelector('[role="alert"]'))).toContain('الخدمة متوقفة الآن.'));
    expect(o.modules()).toEqual([]);
    expect(o.text()).not.toContain('لا صلاحيات');
    o.server.map = map;
    await o.press('إعادة المحاولة');
    await o.until(() => expect(o.modules()).toHaveLength(1));
  });
});
