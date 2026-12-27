import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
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
  id: 'r-fin', name: 'FinanceManager', nameAr: 'مدير مالي', description: 'كل صلاحيات المالية', isSystemRole: false, area: 'Finance', isDefault: true, matchesDefault: true,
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
  const side = [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }];
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([
        { path: 'roles', component: RolesListPage, providers: side },
        { path: 'roles/:id', component: RolePage, providers: side },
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
        if (path === '/api/roles') r.flush(roles);
        else if (path === '/api/permissions/catalog' && catalogFails) {
          catalogFails = false;
          r.flush({ title: 'x' }, { status: 500, statusText: 'x' });
        } else if (path === '/api/permissions/catalog') r.flush(CATALOG);
        else if (!one) r.flush({ title: 'Role.NotFound' }, { status: 404, statusText: 'x' });
        else r.flush(path.endsWith('/members') ? members : one);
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
  return { root, http, settle, all, button, press, search, groups, lists, facts, text: () => clean(root), url: () => TestBed.inject(Router).url };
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

  it('a new role opens on its page, where its permissions are given', async () => {
    const { root, http, settle, press, url } = await open(ADMIN);
    await press('دور جديد');
    const code = root.querySelector<HTMLInputElement>('[role="dialog"] input')!;
    code.value = 'Volunteers';
    code.dispatchEvent(new Event('input'));
    await press('إنشاء الدور');
    const sent = http.expectOne((r) => r.method === 'POST');
    expect(sent.request.body).toEqual({ name: 'Volunteers', nameAr: null, description: null });
    sent.flush({ id: 'r-fin' });
    await settle();
    expect(url()).toBe('/roles/r-fin');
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
    const { text, root } = await open(ADMIN, '/roles?open=r-own', { members: [], detail: detail({ id: 'r-own', area: null, isDefault: false, matchesDefault: null, description: null, permissions: [], effectivePermissions: [] }) });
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
    const { root, facts, all, press, text } = await open(READER, '/roles/r-fin');
    expect([facts(), all('[data-testid="role-members"] li')]).toEqual(seen);
    expect(root.querySelector('[data-testid="record-back"]')!.getAttribute('href')).toBe('/roles');
    await press('فتح الكل');
    expect(text()).toContain('إدارة الصناديق');
  });

  it('who only reads the roles meets a line that says so, and nothing to edit', async () => {
    const { text, root, button, press } = await open(READER, '/roles/r-fin');
    await press('فتح الكل');
    expect(root.querySelectorAll('.ams-pm__row button:not([disabled])')).toHaveLength(0);
    expect(text()).not.toContain('لا تملك هذه الصلاحية');
    expect(text()).toContain('للعرض فقط. تعديل الأدوار لمدير النظام.');
    expect(root.querySelector('[data-testid="role-edit"], [data-testid="role-delete"]')).toBeNull();
    expect(button('حفظ التغييرات')).toBeUndefined();
  });

  it('permissions that did not load are never shown as codes: it says so and tries again', async () => {
    const { root, text, press } = await open(ADMIN, '/roles/r-fin', { catalogFailsOnce: true });
    expect(text()).toContain('تعذّر تحميل الصلاحيات.');
    expect(text()).not.toMatch(/HR\.|Identity\./);
    expect(root.querySelector('ams-permission-matrix')).toBeNull();
    await press('إعادة المحاولة');
    await press('فتح الكل');
    expect(text()).toContain('إدارة الصناديق');
  });

  it('the permissions are edited and saved here', async () => {
    const { root, http, press, settle } = await open(ADMIN, '/roles/r-fin');
    await press('فتح الكل');
    [...root.querySelectorAll<HTMLElement>('[role="checkbox"]')].find((c) => c.closest('.ams-pm__row')?.textContent?.includes('عرض القروض'))!.click();
    await settle();
    await press('حفظ التغييرات');
    await press('حفظ');
    const sent = http.expectOne((r) => r.method === 'PUT');
    expect(sent.request.url).toBe('/api/roles/r-fin/permissions');
    expect([...(sent.request.body as { permissions: string[] }).permissions].sort()).toEqual(['Beneficiaries.Sponsorships.View', 'Finance.Funds.Manage', 'Finance.Loans.View']);
    sent.flush(null);
    await settle();
  });

  it('a deleted role goes back to the list', async () => {
    const { http, press, settle, url, root } = await open(ADMIN, '/roles/r-own', { members: [], detail: detail({ id: 'r-own', isDefault: false, matchesDefault: null, area: null }) });
    await press('حذف الدور');
    [...root.querySelectorAll<HTMLElement>('[role="alertdialog"] button, [role="dialog"] button')].find((b) => b.textContent!.trim().startsWith('حذف'))!.click();
    await settle();
    http.expectOne((r) => r.method === 'DELETE').flush(null);
    await settle();
    expect(url()).toBe('/roles');
  });
});
