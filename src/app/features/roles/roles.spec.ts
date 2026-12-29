import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { leaveGuard } from '@core/router/leave-guard';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { ToastBus } from '@util/toast-bus';
import { RolesListPage } from './list/roles-list';
import type { PermissionCatalogEntry, RoleDetail, RoleMember, RoleSummary } from './models/role.model';
import { RolePage } from './page/role-page';

const role = (over: Partial<RoleSummary>): RoleSummary => ({
  id: 'r0', name: 'Role', nameAr: null, description: null, isSystemRole: false, area: null, isDefault: false, matchesDefault: null, memberCount: 0, permissionCount: 0, ...over,
});
const standard = { isDefault: true, matchesDefault: true };
const ROLES: readonly RoleSummary[] = [
  role({ id: 'r-cook', name: 'Cook', nameAr: 'طاهي', description: 'تحضير الوجبات', area: 'Kitchen', ...standard, matchesDefault: false, memberCount: 11, permissionCount: 9 }),
  role({ id: 'r-own', name: 'KPROOF_X', nameAr: 'منسق المتطوعين', description: null, memberCount: 0, permissionCount: 1 }),
  role({ id: 'r-fin', name: 'FinanceManager', nameAr: 'مدير مالي', description: 'كل صلاحيات المالية', area: 'Finance', ...standard, memberCount: 2, permissionCount: 33 }),
  role({ id: 'r-admin', name: 'Admin', nameAr: 'مدير النظام', description: 'كل الصلاحيات', area: 'System', isSystemRole: true, ...standard, memberCount: 1, permissionCount: 170 }),
];
const permission = (name: string, labelAr: string, impliedBy: string | null = null): PermissionCatalogEntry => {
  const [module, entity, action] = name.split('.');
  return { permission: name, module, entity, action, labelAr, isDangerous: false, impliedBy };
};
const CATALOG: readonly PermissionCatalogEntry[] = [
  permission('HR.Employees.View', 'عرض الموظفين'),
  permission('Identity.Roles.View', 'عرض الأدوار'),
  permission('Settings.Settings.View', 'عرض الإعدادات'),
  permission('Inventory.Beneficiaries.View', 'عرض الأسر'),
  permission('Beneficiaries.Sponsorships.View', 'عرض الكفالات'),
  permission('Inventory.Stock.View', 'عرض الأرصدة'),
  permission('Finance.Funds.View', 'عرض الصناديق'),
  permission('Finance.Funds.Manage', 'إدارة الصناديق', 'Finance.Funds.View'),
  permission('Finance.Loans.View', 'عرض القروض'),
];
const detail = (over: Partial<RoleDetail> = {}): RoleDetail => ({
  id: 'r-fin', version: '0', name: 'FinanceManager', nameAr: 'مدير مالي', description: 'كل صلاحيات المالية', isSystemRole: false, area: 'Finance', isDefault: true, matchesDefault: true, defaultPermissions: ['Finance.Funds.Manage', 'Beneficiaries.Sponsorships.View'],
  permissions: ['Finance.Funds.Manage', 'Beneficiaries.Sponsorships.View'],
  effectivePermissions: ['Beneficiaries.Sponsorships.View', 'Finance.Funds.Manage', 'Finance.Funds.View'],
  ...over,
});
const member = (over: Partial<RoleMember>): RoleMember => ({
  employeeId: 'e1', employeeNumber: 'EMP_0004', firstNameAr: 'منى', lastNameAr: 'السيد', employmentStatus: 'Active', hasSystemAccess: true, departmentNameAr: 'الحسابات', mayOpen: true, ...over,
});
const MEMBERS = [
  member({}),
  member({ employeeId: 'e2', employeeNumber: 'EMP_0005', firstNameAr: 'علي', lastNameAr: 'حسن', hasSystemAccess: false, mayOpen: false }),
  member({ employeeId: 'e3', employeeNumber: 'EMP_0006', firstNameAr: 'هدى', lastNameAr: 'سالم', employmentStatus: 'Suspended', hasSystemAccess: false }),
];

const READER = ['Identity.Roles.View'];
const ADMIN = [...READER, 'Identity.Roles.Create', 'Identity.Roles.Update', 'Identity.Roles.Delete', 'Identity.Roles.AssignPermissions'];

interface Api {
  readonly roles?: readonly RoleSummary[];
  readonly detail?: RoleDetail | null;
  readonly members?: readonly RoleMember[];
  /** The catalog's first read fails; the next ones answer. */
  readonly catalogFailsOnce?: boolean;
}

async function open(held: readonly string[], url = '/roles', { roles = ROLES, detail: one = detail(), members = MEMBERS, catalogFailsOnce = false }: Api = {}) {
  let catalogFails = catalogFailsOnce;
  let [stored, storedRoles] = [one, roles];
  const side = [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }];
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([
        { path: 'roles', component: RolesListPage, providers: side },
        { path: 'roles/:id', component: RolePage, canDeactivate: [leaveGuard], providers: side },
        { path: 'employees/:id', children: [] },
      ]),
      { provide: PermissionService, useValue: { employeeId: signal('me'), has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)) } },
    ],
  });
  const harness = await RouterTestingHarness.create(url);
  const http = TestBed.inject(HttpTestingController);
  const root = harness.fixture.nativeElement as HTMLElement;
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
      for (const r of http.match((q) => q.method === 'GET')) {
        if (r.cancelled) continue;
        const path = r.request.url;
        if (path === '/api/roles') r.flush(storedRoles);
        else if (path === '/api/permissions/catalog' && catalogFails) {
          catalogFails = false;
          r.flush({ title: 'x' }, { status: 500, statusText: 'x' });
        } else if (path === '/api/permissions/catalog') r.flush(CATALOG);
        else if (!stored) r.flush({ title: 'Role.NotFound' }, { status: 404, statusText: 'x' });
        else r.flush(path.endsWith('/members') ? members : stored);
      }
    }
    harness.detectChanges();
  };
  await settle();
  const clean = (e: Element | null | undefined): string => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const all = (selector: string): string[] => [...root.querySelectorAll(selector)].map(clean);
  const button = (name: string): HTMLElement | undefined => [...root.querySelectorAll<HTMLElement>('button')].find((b) => (b.getAttribute('aria-label') ?? clean(b)) === name);
  const press = async (name: string): Promise<void> => {
    const found = button(name);
    if (!found) throw new Error(`no button «${name}» among ${all('button').join(' | ')}`);
    found.click();
    await settle();
  };
  const search = async (text: string): Promise<void> => {
    const box = root.querySelector<HTMLInputElement>('input[type="search"]')!;
    box.value = text;
    box.dispatchEvent(new Event('input'));
    await settle();
  };
  /** Each group's title with the names of its roles. */
  const groups = (): [string, string[]][] => [...root.querySelectorAll('[data-testid^="roles-group-"]')].map((g) => [clean(g.querySelector('h2')), [...g.querySelectorAll('[data-testid^="role-open-"]')].map(clean)]);
  const lists = (): string[] => all('[data-testid^="ready-"]');
  const facts = (): Record<string, string> => Object.fromEntries([...root.querySelectorAll('.facts > div')].map((d) => [clean(d.querySelector('dt')), clean(d.querySelector('dd'))]));
  /** The window on top. */
  const top = (): HTMLElement => [...root.querySelectorAll<HTMLElement>('[role="dialog"]')].at(-1)!;
  /** Presses a button of the window on top. */
  const answer = async (name: string): Promise<void> => {
    [...top().querySelectorAll<HTMLElement>('button')].find((b) => clean(b) === name)!.click();
    await settle();
  };
  const lines = (id: string): string[] => all(`[data-testid="${id}"] li`);
  /** The server has this from now on: the next reads answer with it. */
  const keep = (next: RoleDetail, nextRoles = storedRoles): void => {
    [stored, storedRoles] = [next, nextRoles];
  };
  return { root, http, settle, all, button, press, search, groups, lists, facts, top, answer, lines, keep, go: (to: string) => TestBed.inject(Router).navigateByUrl(to), text: () => clean(root),url: () => TestBed.inject(Router).url };
}

beforeEach(() => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
});
afterEach(() => TestBed.resetTestingModule());

describe('«الأدوار والصلاحيات»', () => {
  it('groups the roles by area, in the order of the roles plan, the association\'s own last', async () => {
    const { groups } = await open(ADMIN);
    expect(groups()).toEqual([
      ['النظام', ['مدير النظام']],
      ['المالية', ['مدير مالي']],
      ['المطبخ', ['طاهي']],
      ['أدوار أضافتها الجمعية', ['منسق المتطوعين']],
    ]);
  });

  it('a role shows its description, members, permissions and where it stands', async () => {
    const { root } = await open(ADMIN);
    const words = (e: Element): string => [...(e.querySelector('.role')?.children ?? [e])].map((x) => x.textContent!.trim()).join(' | ');
    const row = (id: string) => [...root.querySelectorAll(`[data-row-id="${id}"] td`)].map(words);
    expect(row('r-fin')).toEqual(['مدير مالي | كل صلاحيات المالية', '2', '33', 'افتراضي']);
    expect(row('r-cook')).toEqual(['طاهي | تحضير الوجبات', '11', '9', 'معدّل']);
    expect(row('r-own')).toEqual(['منسق المتطوعين | لا يوجد وصف', '0', '1', 'أضافته الجمعية']);
  });

  it('the ready lists narrow, and count what the search found', async () => {
    const { lists, groups, press, search, button, text } = await open(ADMIN);
    expect(lists()).toEqual(['الكل 4', 'المعدّلة 1', 'أضافتها الجمعية 1', 'بلا أعضاء 1']);
    await press('المعدّلة 1');
    expect(groups()).toEqual([['المطبخ', ['طاهي']]]);
    await press('بلا أعضاء 1');
    expect(groups()).toEqual([['أدوار أضافتها الجمعية', ['منسق المتطوعين']]]);
    await press('الكل 4');
    // The description counts, and the hamza and the taa marbuta do not matter.
    await search('الماليه');
    expect(groups()).toEqual([['المالية', ['مدير مالي']]]);
    expect(lists()).toEqual(['الكل 1', 'المعدّلة 0', 'أضافتها الجمعية 0', 'بلا أعضاء 0']);
    await press('المعدّلة 0');
    expect(text()).toContain('لا شيء في هذه القائمة');
    expect(button('عرض الكل')).toBeDefined();
    await press('عرض الكل');
    expect(groups()).toHaveLength(4);
  });

  it('who only reads the roles meets a line that says so, and no button that makes or edits one', async () => {
    const reader = await open(READER);
    expect(reader.text()).toContain('تعرض الأدوار فقط. تعديلها لمدير النظام.');
    expect(reader.button('دور جديد')).toBeUndefined();
    TestBed.resetTestingModule();
    const admin = await open(ADMIN);
    expect(admin.text()).not.toContain('تعرض الأدوار فقط');
    expect(admin.button('دور جديد')).toBeDefined();
  });

  it('a role with an area this page does not know stays in sight', async () => {
    const { groups } = await open(ADMIN, '/roles', { roles: [role({ id: 'r-new', nameAr: 'دور جديد كليًا', area: 'Clinic', ...standard })] });
    expect(groups()).toEqual([['أدوار أضافتها الجمعية', ['دور جديد كليًا']]]);
  });
});

describe('a role\'s side window', () => {
  it('a row opens it, and the address says which role', async () => {
    const { root, settle, url } = await open(ADMIN);
    root.querySelector<HTMLElement>('[data-row-id="r-fin"]')!.click();
    await settle();
    expect(url()).toBe('/roles?open=r-fin');
    expect(root.querySelector('[role="dialog"] h2')!.textContent).toBe('مدير مالي');
  });

  it('its facts, and what it covers in each module it reaches', async () => {
    const { root, facts } = await open(ADMIN, '/roles?open=r-fin');
    const head = root.querySelector('[data-testid="drawer-head"]')!.textContent;
    for (const part of ['افتراضي', 'مدير مالي', 'كل صلاحيات المالية']) expect(head).toContain(part);
    expect(facts()).toEqual({ المجال: 'المالية', 'رمز الدور': 'FinanceManager', الصلاحيات: '3 صلاحيات', الأعضاء: '3 أعضاء' });
    // Two of the three finance permissions: one given, one that it implies. The sponsorships are with the families.
    const shares = [...root.querySelectorAll('[data-testid="role-shares"] li')].map((li) => [...li.children].slice(0, 2).map((c) => c.textContent!.trim()));
    expect(shares).toEqual([
      ['الأسر والكفالات', '1 من 2'],
      ['الحسابات', '2 من 3'],
    ]);
  });

  it('a member\'s name opens the person only for a reader who may see them', async () => {
    const { root } = await open(READER, '/roles?open=r-fin');
    const people = [...root.querySelectorAll('[data-testid="role-members"] li')].map((li) => ({
      name: li.querySelector('b, a')!.textContent!.trim(),
      link: li.querySelector('a')?.getAttribute('href') ?? null,
      line: li.querySelector('small')!.textContent!.replace(/\s+/g, ' ').trim(),
      state: li.querySelector('ams-pill')!.textContent!.trim(),
    }));
    expect(people).toEqual([
      { name: 'منى السيد', link: '/employees/e1?tab=access', line: 'EMP_0004 · الحسابات', state: 'لديه دخول' },
      { name: 'علي حسن', link: null, line: 'EMP_0005 · الحسابات', state: 'بلا دخول' },
      { name: 'هدى سالم', link: '/employees/e3?tab=access', line: 'EMP_0006 · الحسابات', state: 'موقوف' },
    ]);
  });

  it('a role with no members and no permissions says so', async () => {
    const { text, root } = await open(ADMIN, '/roles?open=r-own', { members: [], detail: detail({ id: 'r-own', area: null, isDefault: false, matchesDefault: null, defaultPermissions: null, description: null, permissions: [], effectivePermissions: [] }) });
    expect(text()).toContain('بلا صلاحيات.');
    expect(text()).toContain('لا أعضاء. يُسند الدور من ملف الموظف.');
    expect(root.querySelector('[data-testid="drawer-head"]')!.textContent).toContain('أضافته الجمعية');
  });

  it.each([
    ['who may edit', ADMIN, 'تعديل الصلاحيات'],
    ['who only reads', READER, 'عرض الصلاحيات'],
  ])('%s: its button opens the role\'s page', async (_, held, name) => {
    const { root, press, url, button } = await open(held, '/roles?open=r-fin');
    expect(button(name === 'تعديل الصلاحيات' ? 'عرض الصلاحيات' : 'تعديل الصلاحيات')).toBeUndefined();
    // In the window's foot, which stays in sight while the body scrolls.
    expect(button(name)!.closest('.ams-drawer__foot')).not.toBeNull();
    await press(name);
    expect(url()).toBe('/roles/r-fin');
    expect(root.querySelector('[role="dialog"]')).toBeNull();
    expect(root.querySelector('h1')!.textContent).toBe('مدير مالي');
  });

  it('a role that is gone says so, at the side and on its page', async () => {
    for (const url of ['/roles?open=r-x', '/roles/r-x']) {
      const { root } = await open(ADMIN, url, { detail: null });
      expect(root.querySelector('[data-testid="role-missing"]')!.textContent).toContain('هذا الدور غير موجود.');
      TestBed.resetTestingModule();
    }
  });
});

describe('a role\'s page', () => {
  it('has the window\'s facts and members, the permissions by their Arabic names, and the way back', async () => {
    const window = await open(READER, '/roles?open=r-fin');
    const seen = [window.facts(), window.all('[data-testid="role-members"] li')];
    TestBed.resetTestingModule();
    const { root, facts, all, text } = await open(READER, '/roles/r-fin');
    expect([facts(), all('[data-testid="role-members"] li')]).toEqual(seen);
    expect(root.querySelector('[data-testid="record-back"]')!.getAttribute('href')).toBe('/roles');
    expect(text()).toContain('إدارة الصناديق');
  });

  it('who only reads the roles meets a line that says so, and nothing to edit', async () => {
    const { text, root, button } = await open(READER, '/roles/r-fin');
    expect(root.querySelectorAll('input[type="checkbox"]').length).toBeGreaterThan(0);
    expect(root.querySelectorAll('input[type="checkbox"]:not([disabled])')).toHaveLength(0);
    expect(text()).not.toContain('لا تملك هذه الصلاحية');
    expect(text()).toContain('للعرض فقط. تعديل الأدوار لمدير النظام.');
    expect(root.querySelector('[data-testid="role-edit"], [data-testid="role-delete"]')).toBeNull();
    expect(button('حفظ الصلاحيات')).toBeUndefined();
  });

  it('permissions that did not load are never shown as codes: it says so and tries again', async () => {
    const { root, text, press } = await open(ADMIN, '/roles/r-fin', { catalogFailsOnce: true });
    expect(text()).toContain('تعذّر تحميل الصلاحيات.');
    expect(text()).not.toMatch(/HR\.|Identity\./);
    expect(root.querySelector('input[type="checkbox"]')).toBeNull();
    await press('إعادة المحاولة');
    expect(text()).toContain('إدارة الصناديق');
  });

  it('a deleted role goes back to the list', async () => {
    const { http, press, settle, url, root } = await open(ADMIN, '/roles/r-own', { members: [], detail: detail({ id: 'r-own', isDefault: false, matchesDefault: null, defaultPermissions: null, area: null }) });
    await press('حذف الدور');
    [...root.querySelectorAll<HTMLElement>('[role="alertdialog"] button, [role="dialog"] button')].find((b) => b.textContent!.trim().startsWith('حذف'))!.click();
    await settle();
    http.expectOne((r) => r.method === 'DELETE').flush(null);
    await settle();
    expect(url()).toBe('/roles');
  });
});

/** Against its definition: seeing the loans and the employees was added, managing the funds is missing. Seeing the funds is no
 * difference: the definition brings it with managing them, this role was given it by itself. */
const CHANGED = detail({
  matchesDefault: false,
  permissions: ['Finance.Funds.View', 'Finance.Loans.View', 'HR.Employees.View', 'Beneficiaries.Sponsorships.View'],
  effectivePermissions: ['Beneficiaries.Sponsorships.View', 'Finance.Funds.View', 'Finance.Loans.View', 'HR.Employees.View'],
});

describe.each([
  ['at the side', '/roles?open=r-fin'],
  ['on its page', '/roles/r-fin'],
])('a default role that was changed, %s', (_, url) => {
  it('says how many permissions were added and how many are missing', async () => {
    const { root, text } = await open(READER, url, { detail: CHANGED });
    expect(root.querySelector('[data-testid="drawer-head"], .ams-top')!.textContent).toContain('معدّل');
    expect(text()).toContain('لا يطابق تعريفه الافتراضي: زادت صلاحيتان، نقصت صلاحية واحدة.');
  });

  it('names only the side that differs', async () => {
    const { text } = await open(READER, url, { detail: { ...CHANGED, permissions: ['Finance.Funds.Manage'], effectivePermissions: ['Finance.Funds.Manage', 'Finance.Funds.View'] } });
    expect(text()).toContain('لا يطابق تعريفه الافتراضي: نقصت صلاحية واحدة.');
  });

  it('is not one when it allows what its definition allows, whatever it was given', async () => {
    const { root, text, button } = await open(ADMIN, url, { detail: detail({ permissions: ['Finance.Funds.Manage', 'Finance.Funds.View', 'Beneficiaries.Sponsorships.View'] }) });
    expect(root.querySelector('[data-testid="drawer-head"], .ams-top')!.textContent).toContain('افتراضي');
    expect(text()).not.toContain('لا يطابق تعريفه الافتراضي');
    expect(button('استعادة الصلاحيات الافتراضية')).toBeUndefined();
  });

  it('is restored after a window that lists what is added, what is removed and how many people it reaches', async () => {
    const { http, press, settle, top, answer, lines, keep, root, text, facts } = await open(ADMIN, url, { detail: CHANGED });
    await press('استعادة الصلاحيات الافتراضية');
    expect(top().querySelector('h2')!.textContent).toBe('استعادة الصلاحيات الافتراضية');
    for (const part of ['يعود دور «مدير مالي» كما عُرّف في النظام.', 'يسري على 3 أعضاء في الدور.', 'تُزال (2)', 'تُضاف (1)']) expect(top().textContent).toContain(part);
    expect(lines('role-save-removed')).toEqual(['عرض الموظفين', 'عرض القروض']);
    expect(lines('role-save-added')).toEqual(['إدارة الصناديق']);
    expect(top().textContent).toContain('من هو داخل النظام الآن تصله الصلاحية المضافة خلال ربع ساعة، وتزول عنه المحذوفة خلال دقيقة.');
    expect(top().textContent).not.toContain('ضاع');
    http.expectNone((r) => r.method === 'POST');

    await answer('استعادة');
    const request = http.expectOne((r) => r.method === 'POST');
    expect(request.request.url).toBe('/api/roles/r-fin/restore-defaults');
    keep(detail());
    request.flush(null);
    await settle();
    expect(root.querySelector('[data-testid="drawer-head"], .ams-top')!.textContent).toContain('افتراضي');
    expect(text()).not.toContain('لا يطابق تعريفه الافتراضي');
    expect(text()).not.toContain('استعادة الصلاحيات الافتراضية');
    expect(facts()['الصلاحيات']).toBe('3 صلاحيات');
  });

  it('says when nobody has it now', async () => {
    const { press, top } = await open(ADMIN, url, { detail: CHANGED, members: [] });
    await press('استعادة الصلاحيات الافتراضية');
    expect(top().textContent).toContain('لا أعضاء في الدور الآن.');
  });

  it('stays as it is when the API refuses, and the window says why', async () => {
    const { http, press, settle, top, answer, text } = await open(ADMIN, url, { detail: CHANGED });
    await press('استعادة الصلاحيات الافتراضية');
    await answer('استعادة');
    http.expectOne((r) => r.method === 'POST').flush({ title: 'Role.X', status: 409, detail: 'سبب الرفض كما كتبه الخادم.' }, { status: 409, statusText: 'x' });
    await settle();
    expect(top().textContent).toContain('سبب الرفض كما كتبه الخادم.');
    await answer('رجوع');
    expect(text()).toContain('زادت صلاحيتان، نقصت صلاحية واحدة');
  });

  it.each([
    ['who may give any permission', [...READER, 'Identity.Roles.AssignPermissions'], true],
    ['who only edits roles', [...READER, 'Identity.Roles.Update'], false],
    ['who only reads them', READER, false],
  ])('%s: the button is there only for who the API accepts', async (_name, held, there) => {
    const { button } = await open(held, url, { detail: CHANGED });
    expect(!!button('استعادة الصلاحيات الافتراضية')).toBe(there);
  });

  it('a role the association added has nothing to go back to', async () => {
    const { button, text } = await open(ADMIN, url, { detail: { ...CHANGED, isDefault: false, matchesDefault: null, defaultPermissions: null } });
    expect(button('استعادة الصلاحيات الافتراضية')).toBeUndefined();
    expect(text()).not.toContain('لا يطابق تعريفه الافتراضي');
  });
});

describe.each(['/roles?open=r-fin', '/roles/r-fin'])('restoring a role that someone else changed meanwhile (%s)', (url) => {
  const STALE = 'تغيّر هذا الدور بعد أن فتحته، فلم يُحفظ شيء. راجعه كما هو الآن ثم أعد المحاولة.';
  const refusedOnce = async (now: RoleDetail) => {
    const page = await open(ADMIN, url, { detail: { ...CHANGED, version: 'opened' } });
    const { http, press, answer, keep, settle } = page;
    await press('استعادة الصلاحيات الافتراضية');
    await answer('استعادة');
    const request = http.expectOne((r) => r.method === 'POST');
    expect(request.request.headers.get('If-Match')).toBe('"opened"');
    keep(now);
    request.flush({ title: 'Role.Stale', status: 409, detail: STALE }, { status: 409, statusText: 'x' });
    await settle();
    return page;
  };

  it('says so in the server\'s words, lists what goes from the role as it is now, and can be sent again on it', async () => {
    const { http, top, lines, answer } = await refusedOnce({ ...CHANGED, version: 'theirs', permissions: [...CHANGED.permissions, 'Settings.Settings.View'], effectivePermissions: [...CHANGED.effectivePermissions, 'Settings.Settings.View'] });
    expect(top().textContent).toContain(STALE);
    expect(lines('role-save-removed')).toEqual(['عرض الموظفين', 'عرض الإعدادات', 'عرض القروض']);
    await answer('استعادة');
    expect(http.expectOne((r) => r.method === 'POST').request.headers.get('If-Match')).toBe('"theirs"');
  });

  it('says so also when the other person restored it, and nothing is left to restore', async () => {
    const { root, top, answer } = await refusedOnce(detail({ version: 'theirs' }));
    expect(top()?.textContent).toContain(STALE);
    expect(root.querySelector('[data-testid="drawer-head"], .ams-top')!.textContent).toContain('افتراضي');
    await answer('رجوع');
    expect(root.textContent).not.toContain(STALE);
  });
});

describe('restoring a role', () => {
  it('that someone else changed meanwhile keeps the changes that wait on its page', async () => {
    const { http, root, press, answer, keep, settle, text } = await open(ADMIN, '/roles/r-fin', { detail: CHANGED });
    await press('منح الكل في الحسابات');
    await press('استعادة الصلاحيات الافتراضية');
    await answer('استعادة');
    keep({ ...CHANGED, version: 'theirs', permissions: [...CHANGED.permissions, 'Settings.Settings.View'], effectivePermissions: [...CHANGED.effectivePermissions, 'Settings.Settings.View'] });
    http.expectOne((r) => r.method === 'POST').flush({ title: 'Role.Stale', status: 409, detail: 'x' }, { status: 409, statusText: 'x' });
    await settle();
    await answer('رجوع');
    expect(root.querySelector('[data-testid="role-save-bar"]')!.textContent).toContain('تغيير واحد لم يُحفظ');
    expect(text()).toContain('زادت 3 صلاحيات');
  });

  it.each(['/roles?open=r-fin', '/roles/r-fin'])('with no answer may be done: it says so and the role is read again (%s)', async (url) => {
    const { http, press, settle, top, answer, keep, root } = await open(ADMIN, url, { detail: CHANGED });
    await press('استعادة الصلاحيات الافتراضية');
    await answer('استعادة');
    http.expectOne((r) => r.method === 'POST').error(new ProgressEvent('error'));
    await settle();
    expect(top().textContent).toContain('وقد يكون رجوع الدور إلى صلاحياته الافتراضية تم.');
    await answer('استعادة');
    keep(detail());
    http.expectOne((r) => r.method === 'POST').error(new ProgressEvent('error'));
    await settle();
    expect(root.querySelector('[data-testid="drawer-head"], .ams-top')!.textContent).toContain('افتراضي');
  });

  it('left while it ran brings the list up to date, and a refusal is still said', async () => {
    const { http, press, settle, answer, keep, lists, go } = await open(ADMIN, '/roles?open=r-cook', { detail: { ...CHANGED, id: 'r-cook' } });
    const toasts = (): string[] => TestBed.inject(ToastBus).messages().map((m) => m.text);
    const leaveWhileItRuns = async () => {
      await press('استعادة الصلاحيات الافتراضية');
      await answer('استعادة');
      await go('/roles');
      await settle();
      return http.expectOne((r) => r.method === 'POST');
    };
    const refused = await leaveWhileItRuns();
    refused.flush({ title: 'Role.X', status: 409, detail: 'رفض الخادم.' }, { status: 409, statusText: 'x' });
    await settle();
    expect(toasts()).toEqual(['رفض الخادم.']);
    await go('/roles?open=r-cook');
    await settle();
    const restored = await leaveWhileItRuns();
    expect(lists()).toContain('المعدّلة 1');
    keep(detail({ id: 'r-cook' }), ROLES.map((r) => (r.id === 'r-cook' ? { ...r, matchesDefault: true } : r)));
    restored.flush(null);
    await settle();
    expect(lists()).toContain('المعدّلة 0');
  });

  it('from the side window brings the list up to date with it', async () => {
    const { http, press, settle, answer, keep, lists } = await open(ADMIN, '/roles?open=r-cook', { detail: { ...CHANGED, id: 'r-cook' } });
    expect(lists()).toContain('المعدّلة 1');
    await press('استعادة الصلاحيات الافتراضية');
    await answer('استعادة');
    keep(detail({ id: 'r-cook' }), ROLES.map((r) => (r.id === 'r-cook' ? { ...r, matchesDefault: true } : r)));
    http.expectOne((r) => r.method === 'POST').flush(null);
    await settle();
    expect(lists()).toContain('المعدّلة 0');
  });

  it('at the side leaves the focus in the window, though the button that asked is gone', async () => {
    const { http, root, press, settle, answer, keep, button } = await open(ADMIN, '/roles?open=r-fin', { detail: CHANGED });
    document.body.append(root);
    button('استعادة الصلاحيات الافتراضية')!.focus();
    await press('استعادة الصلاحيات الافتراضية');
    await answer('استعادة');
    keep(detail());
    http.expectOne((r) => r.method === 'POST').flush(null);
    await settle();
    expect(document.activeElement).toBe(button('تعديل الصلاحيات'));
  });

  it('nobody leaves the page while it runs', async () => {
    const { http, press, settle, answer, go, url, keep } = await open(ADMIN, '/roles/r-fin', { detail: CHANGED });
    await press('استعادة الصلاحيات الافتراضية');
    await answer('استعادة');
    expect(await go('/roles')).toBe(false);
    expect(url()).toBe('/roles/r-fin');
    keep(detail());
    http.expectOne((r) => r.method === 'POST').flush(null);
    await settle();
    expect(await go('/roles')).toBe(true);
  });

  it('with changes waiting on its page says they will be lost; going back keeps them, restoring drops them', async () => {
    const { http, root, press, settle, top, answer, lines, keep } = await open(ADMIN, '/roles/r-fin', { detail: CHANGED });
    const bar = (): Element | null => root.querySelector('[data-testid="role-save-bar"]');
    await press('منح الكل في الحسابات');
    expect(bar()!.textContent).toContain('تغيير واحد لم يُحفظ');

    await press('استعادة الصلاحيات الافتراضية');
    expect(top().textContent).toContain('غيّرت صلاحيات في هذه الصفحة ولم تحفظها. إن استعدت الآن ضاع ما غيّرته.');
    // What is listed is what happens to the role as it is saved, not to what waits here.
    expect(lines('role-save-added')).toEqual(['إدارة الصناديق']);
    await answer('رجوع');
    expect(bar()!.textContent).toContain('تغيير واحد لم يُحفظ');

    await press('استعادة الصلاحيات الافتراضية');
    await answer('استعادة');
    keep(detail());
    http.expectOne((r) => r.method === 'POST').flush(null);
    await settle();
    expect(bar()).toBeNull();
    http.expectNone((r) => r.method === 'PUT');
  });
});
