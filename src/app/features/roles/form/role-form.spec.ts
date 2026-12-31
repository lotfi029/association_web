import { Location } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { ToastBus } from '@util/toast-bus';
import { TypedWork } from '@ui/overlay/typed-work';
import { RolesListPage } from '../list/roles-list';
import type { RoleDetail, RoleMember, RoleSummary } from '../models/role.model';
import { RolePage } from '../page/role-page';

type Role = RoleDetail & RoleSummary;
const role = (over: Partial<Role>): Role => ({
  id: 'r0', version: '0', name: 'Role', nameAr: null, description: null, isSystemRole: false, area: null, isDefault: false, matchesDefault: null, defaultPermissions: null, memberCount: 0, permissionCount: 0, permissions: [], effectivePermissions: [], ...over,
});
const standard = { isDefault: true, matchesDefault: true };
const ACCOUNTANT = role({
  id: 'r-acc', name: 'Accountant', nameAr: 'محاسب', description: 'القيود اليومية', area: 'Finance', ...standard, memberCount: 2,
  permissions: ['Finance.Funds.Manage', 'Finance.Loans.View'], effectivePermissions: ['Finance.Funds.Manage', 'Finance.Funds.View', 'Finance.Loans.View'],
});
const OWN = role({ id: 'r-own', name: 'Volunteers', nameAr: 'منسق المتطوعين', description: 'متابعة المتطوعين' });
const ADMIN_ROLE = role({ id: 'r-admin', name: 'Admin', nameAr: 'مدير النظام', area: 'System', isSystemRole: true, ...standard, memberCount: 1 });
/** What the API makes of the new role: nothing in it yet. */
const NEW = role({ id: 'r-new', version: 'new-1', name: 'JuniorAccountant', nameAr: 'محاسب مساعد' });
const ROLES = [ACCOUNTANT, OWN, ADMIN_ROLE];
const CATALOG = [{ permission: 'Finance.Loans.View', module: 'Finance', entity: 'Loans', action: 'View', labelAr: 'عرض القروض', isDangerous: false, impliedBy: null }];
const MEMBER: RoleMember = { employeeId: 'e1', employeeNumber: 'EMP_0004', firstNameAr: 'منى', lastNameAr: 'السيد', employmentStatus: 'Active', hasSystemAccess: true, departmentNameAr: 'الحسابات', mayOpen: true };

const READER = ['Identity.Roles.View'];
const ADMIN = [...READER, 'Identity.Roles.Create', 'Identity.Roles.Update', 'Identity.Roles.Delete', 'Identity.Roles.AssignPermissions'];

async function open(url: string, { held = ADMIN, members = [] }: { held?: readonly string[]; members?: readonly RoleMember[] } = {}) {
  const side = [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }];
  const toast = vi.fn();
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([
        { path: 'roles', component: RolesListPage, providers: side },
        { path: 'roles/:id', component: RolePage, providers: side },
      ]),
      { provide: ToastBus, useValue: { show: toast } },
      { provide: PermissionService, useValue: { employeeId: signal('me'), has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)) } },
    ],
  });
  const harness = await RouterTestingHarness.create(url);
  const http = TestBed.inject(HttpTestingController);
  const root = harness.fixture.nativeElement as HTMLElement;
  /** The server's roles; a test changes them as the API would. */
  const server = { roles: ROLES as readonly Role[], listReads: 0, listFails: false, roleFails: '', roleReads: [] as string[] };
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
      for (const r of http.match((q) => q.method === 'GET')) {
        if (r.cancelled) continue;
        const path = r.request.url;
        if (path === '/api/roles') {
          server.listReads++;
          if (server.listFails) r.flush({ title: 'x', detail: 'x' }, { status: 500, statusText: 'x' });
          else r.flush(server.roles);
        } else if (path === '/api/permissions/catalog') r.flush(CATALOG);
        else if (path.endsWith('/members')) r.flush(members);
        else {
          server.roleReads.push(path);
          const found = [...server.roles, NEW].find((x) => path === `/api/roles/${x.id}`);
          if (server.roleFails) r.flush({ title: 'Hr.Busy', status: 503, detail: server.roleFails }, { status: 503, statusText: 'x' });
          else if (found) r.flush(found);
          else r.flush({ title: 'Role.NotFound' }, { status: 404, statusText: 'x' });
        }
      }
    }
    harness.detectChanges();
  };
  await settle();
  const clean = (e: Element | null | undefined): string => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const nameOf = (e: Element): string => e.getAttribute('aria-label') ?? clean(e);
  const windows = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('[role="dialog"]')];
  const top = (): HTMLElement => windows().at(-1) ?? root;
  /** A button by its words, in the window on top (or on the page when none is open). */
  const button = (name: string): HTMLButtonElement | undefined => [...top().querySelectorAll('button')].find((b) => nameOf(b) === name);
  const press = async (name: string): Promise<void> => {
    const found = button(name);
    if (!found) throw new Error(`no button «${name}» among ${[...top().querySelectorAll('button')].map(nameOf).join(' | ')}`);
    found.focus();
    found.click();
    await settle();
  };
  const labels = (): string[] => [...top().querySelectorAll('label')].map(clean);
  const field = (label: string): HTMLInputElement | HTMLSelectElement => {
    const found = [...top().querySelectorAll('label')].find((l) => clean(l) === label);
    if (!found) throw new Error(`no field «${label}» among ${labels().join(' | ')}`);
    return root.querySelector<HTMLInputElement | HTMLSelectElement>(`[id="${found.getAttribute('for')}"]`)!;
  };
  const type = async (label: string, value: string): Promise<void> => {
    const input = field(label);
    input.value = value;
    input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
    await settle();
  };
  const answer = async (request: TestRequest, body: object | null, headers: Record<string, string> = {}): Promise<void> => {
    request.flush(body, { headers });
    await settle();
  };
  const refuse = async (request: TestRequest, detail: string, title = 'Role.Refused', errors: Record<string, readonly string[]> = { [title]: [detail] }, status = 409): Promise<void> => {
    request.flush({ type: 'x', title, status, detail, errors }, { status, statusText: 'x' });
    await settle();
  };
  /** The connection is lost before the answer comes. */
  const lose = async (request: TestRequest): Promise<void> => {
    request.error(new ProgressEvent('error'));
    await settle();
  };
  return {
    root, server, settle, windows, top, button, press, field, type, labels, answer, refuse, lose,
    /** The address changes under an open window, as the browser's Back does it. */
    go: async (to: string) => {
      await TestBed.inject(Router).navigateByUrl(to);
      await settle();
    },
    /** What is said of the code of a role that is there. */
    code: () => clean(top().querySelector('[data-testid="role-code"]')),
    heading: () => clean(root.querySelector('h1')),
    /** What is wrong with a field, as shown beside it. */
    wrong: (label: string) => clean(field(label).closest('.ams-fgroup')?.querySelector('[data-field-error]')),
    sent: (method: string, path: string) => http.expectOne((r) => r.method === method && r.url === path),
    nothingSent: () => http.expectNone((r) => r.method !== 'GET'),
    alert: () => clean(top().querySelector('[role="alert"]')),
    copyFailed: () => clean(root.querySelector('[data-testid="role-copy-failed"]')),
    says: () => clean(top()),
    title: () => clean(top().querySelector('h2')),
    listed: (code: string) => clean(root.querySelector(`[data-testid="role-open-${code}"]`)),
    url: () => TestBed.inject(Router).url,
    toasts: () => toast.mock.calls.map((c) => c[0] as string),
  };
}

beforeEach(() => {
  localStorage.clear();
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
});
afterEach(() => TestBed.resetTestingModule());

/** The window with a name and a code that no role has. */
async function filled(copy = '') {
  const page = await open('/roles');
  await page.press('دور جديد');
  await page.type('اسم الدور', ' محاسب مساعد ');
  await page.type('رمز الدور', 'JuniorAccountant');
  if (copy) await page.type('الصلاحيات', copy);
  return page;
}

describe('«دور جديد»', () => {
  it('asks for the name, a description, the code and where to start from, and says that the code is fixed', async () => {
    const { press, labels, field, title, says } = await open('/roles');
    await press('دور جديد');
    expect(title()).toBe('دور جديد');
    expect(labels()).toEqual(['اسم الدور', 'الوصف', 'رمز الدور', 'الصلاحيات']);
    expect(says()).toContain('لا يتغير بعد الحفظ');
    // Every role but the Admin's can be the start.
    expect([...(field('الصلاحيات') as HTMLSelectElement).options].map((o) => o.textContent!.trim())).toEqual(['ابدأ بلا صلاحيات', 'نسخة من محاسب', 'نسخة من منسق المتطوعين']);
  });

  it('a name or a code that is missing, malformed or used is refused beside its field, and nothing is sent', async () => {
    const { press, type, wrong, nothingSent } = await open('/roles');
    await press('دور جديد');
    await press('حفظ الدور');
    expect(wrong('اسم الدور')).toBe('اكتب اسم الدور.');
    expect(wrong('رمز الدور')).toBe('رمز الدور حروف إنجليزية وأرقام بلا مسافات.');
    await type('اسم الدور', 'محاسب ');
    await type('رمز الدور', 'accountant');
    expect(wrong('اسم الدور')).toBe('');
    await press('حفظ الدور');
    expect(wrong('اسم الدور')).toBe('يوجد دور بهذا الاسم.');
    expect(wrong('رمز الدور')).toBe('رمز الدور مستخدم.');
    await type('رمز الدور', 'رمز');
    await press('حفظ الدور');
    expect(wrong('رمز الدور')).toBe('رمز الدور حروف إنجليزية وأرقام بلا مسافات.');
    nothingSent();
  });

  it('a name taken since the page was opened is refused too', async () => {
    const { server, press, wrong, nothingSent } = await filled();
    server.roles = [...ROLES, role({ id: 'r-other', name: 'Other', nameAr: 'محاسب مساعد' })];
    await press('حفظ الدور');
    expect(wrong('اسم الدور')).toBe('يوجد دور بهذا الاسم.');
    nothingSent();
  });

  it('without permissions it is one call, and the role\'s page opens', async () => {
    const { press, sent, answer, url, toasts, copyFailed } = await filled();
    await press('حفظ الدور');
    const create = sent('POST', '/api/roles');
    expect(create.request.body).toEqual({ name: 'JuniorAccountant', nameAr: 'محاسب مساعد', description: null });
    await answer(create, { id: 'r-new' });
    expect(url()).toBe('/roles/r-new');
    expect(toasts()).toEqual(['حُفظ الدور. اختر صلاحياته الآن.']);
    expect(copyFailed()).toBe('');
  });

  it('a copy creates the role, then gives it what the other role was given', async () => {
    const { press, sent, nothingSent, answer, server, url, copyFailed } = await filled('r-acc');
    await press('حفظ الدور');
    const create = sent('POST', '/api/roles');
    nothingSent();
    await answer(create, { id: 'r-new' });
    const permissions = sent('PUT', '/api/roles/r-new/permissions');
    expect(permissions.request.body).toEqual({ permissions: ['Finance.Funds.Manage', 'Finance.Loans.View'] });
    // It names the state of the new role, like every save; this create did not answer it, so the role was read.
    expect(server.roleReads).toContain('/api/roles/r-new');
    expect(permissions.request.headers.get('If-Match')).toBe('"new-1"');
    expect(url()).toBe('/roles');
    await answer(permissions, null);
    expect(url()).toBe('/roles/r-new');
    expect(copyFailed()).toBe('');
  });

  it('a copy names the version that the create answered, and does not read the new role for it', async () => {
    const { press, sent, answer, server, url, toasts, copyFailed } = await filled('r-acc');
    await press('حفظ الدور');
    await answer(sent('POST', '/api/roles'), { id: 'r-new' }, { ETag: '"made-1"' });
    const permissions = sent('PUT', '/api/roles/r-new/permissions');
    expect(permissions.request.headers.get('If-Match')).toBe('"made-1"');
    expect(server.roleReads).not.toContain('/api/roles/r-new');
    await answer(permissions, null);
    expect(url()).toBe('/roles/r-new');
    expect(toasts()).toEqual(['حُفظ الدور. راجع صلاحياته الآن.']);
    expect(copyFailed()).toBe('');
  });

  it('a new role that someone else changed before the copy: its page says so in the server\'s words, with the role as it is now, until it is saved', async () => {
    const stale = 'تغيّر هذا الدور بعد أن فتحته، فلم يُحفظ شيء. راجعه كما هو الآن ثم أعد المحاولة.';
    const { root, press, settle, sent, answer, refuse, server, url, heading, copyFailed } = await filled('r-acc');
    await press('حفظ الدور');
    await answer(sent('POST', '/api/roles'), { id: 'r-new' }, { ETag: '"made-1"' });
    const theirs = { ...NEW, version: 'theirs', nameAr: 'محاسب جديد', permissions: ['Finance.Funds.Manage'], effectivePermissions: ['Finance.Funds.Manage'] };
    server.roles = [...ROLES, theirs];
    await refuse(sent('PUT', '/api/roles/r-new/permissions'), stale, 'Role.Stale');
    expect(url()).toBe('/roles/r-new');
    expect(server.roleReads).toContain('/api/roles/r-new');
    expect(heading()).toContain('محاسب جديد');
    // It has what the other person gave, so it is not said to be empty.
    expect(copyFailed()).toBe(`لم تُنسخ صلاحيات «محاسب». ${stale}`);
    root.querySelector<HTMLInputElement>('[data-testid="permission-row-Finance.Loans.View"] input')!.click();
    await settle();
    await press('حفظ الصلاحيات');
    await press('حفظ الصلاحيات');
    const given = sent('PUT', '/api/roles/r-new/permissions');
    expect(given.request.headers.get('If-Match')).toBe('"theirs"');
    expect(given.request.body).toEqual({ permissions: ['Finance.Funds.Manage', 'Finance.Loans.View'] });
    server.roles = [...ROLES, { ...theirs, version: 'mine', permissions: ['Finance.Funds.Manage', 'Finance.Loans.View'] }];
    await answer(given, null, { ETag: '"mine"' });
    expect(copyFailed()).toBe('');
    // Nor is it said again when the page is opened from the same place in the history.
    expect((TestBed.inject(Location).getState() as { failedCopy?: unknown }).failedCopy).toBeUndefined();
  });

  it('when the permissions are refused, the role\'s page says that it is empty and why, until it has some', async () => {
    const { press, sent, answer, refuse, url, copyFailed, server } = await filled('r-acc');
    await press('حفظ الدور');
    await answer(sent('POST', '/api/roles'), { id: 'r-new' });
    await refuse(sent('PUT', '/api/roles/r-new/permissions'), 'إحدى الصلاحيات غير متاحة.');
    expect(url()).toBe('/roles/r-new');
    expect(copyFailed()).toBe('لم تُنسخ صلاحيات «محاسب»، فالدور الآن بلا صلاحيات. إحدى الصلاحيات غير متاحة.');
    // Another edit reads the role again; by then it has a permission.
    server.roles = [...ROLES, { ...NEW, permissions: ['Finance.Loans.View'] }];
    await press('تعديل الاسم والوصف');
    await press('حفظ الدور');
    await answer(sent('PUT', '/api/roles/r-new'), null);
    expect(copyFailed()).toBe('');
  });

  it('under that line the permissions are given on the same page, and the line goes with the first save', async () => {
    const { root, press, settle, sent, answer, refuse, copyFailed, server } = await filled('r-acc');
    await press('حفظ الدور');
    await answer(sent('POST', '/api/roles'), { id: 'r-new' });
    await refuse(sent('PUT', '/api/roles/r-new/permissions'), 'إحدى الصلاحيات غير متاحة.');
    root.querySelector<HTMLInputElement>('[data-testid="permission-row-Finance.Loans.View"] input')!.click();
    await settle();
    // Only chosen so far: the role is still empty.
    expect(copyFailed()).toContain('فالدور الآن بلا صلاحيات.');
    await press('حفظ الصلاحيات');
    await press('حفظ الصلاحيات');
    const given = sent('PUT', '/api/roles/r-new/permissions');
    expect(given.request.body).toEqual({ permissions: ['Finance.Loans.View'] });
    server.roles = [...ROLES, { ...NEW, permissions: ['Finance.Loans.View'], effectivePermissions: ['Finance.Loans.View'] }];
    await answer(given, null);
    expect(copyFailed()).toBe('');
  });

  it('a refused role keeps the window open with what was typed and the server\'s reason', async () => {
    const { press, sent, refuse, url, alert, field, button } = await filled('r-acc');
    await press('حفظ الدور');
    await refuse(sent('POST', '/api/roles'), 'رمز الدور محجوز.');
    expect(alert()).toBe('رمز الدور محجوز.');
    expect(field('اسم الدور').value).toBe(' محاسب مساعد ');
    expect(button('حفظ الدور')!.disabled).toBe(false);
    expect(url()).toBe('/roles');
  });

  it('with no answer it says that the role may be there, and the list is read again', async () => {
    const { press, sent, server, settle, alert } = await filled();
    await press('حفظ الدور');
    const reads = server.listReads;
    sent('POST', '/api/roles').flush(null, { status: 504, statusText: 'x' });
    await settle();
    expect(alert()).toContain('وقد يكون الدور أُنشئ. راجع قائمة الأدوار');
    expect(server.listReads).toBe(reads + 1);
  });

  it('when the roles can not be read to compare the names, nothing is made', async () => {
    const { press, server, alert, nothingSent } = await filled();
    server.listFails = true;
    await press('حفظ الدور');
    expect(alert()).not.toBe('');
    nothingSent();
  });

  it('who may not give every permission starts from none, and is not offered a copy', async () => {
    const { press, labels, says } = await open('/roles', { held: [...READER, 'Identity.Roles.Create', 'Identity.Roles.Update'] });
    await press('دور جديد');
    expect(labels()).toEqual(['اسم الدور', 'الوصف', 'رمز الدور']);
    expect(says()).toContain('يبدأ الدور بلا صلاحيات');
    TestBed.resetTestingModule();
    const other = await open('/roles');
    await other.press('دور جديد');
    expect(other.says()).not.toContain('يبدأ الدور بلا صلاحيات');
  });

  it.each([
    ['a used code', 409, 'Role.DuplicateName', undefined, 'يوجد دور بهذا الاسم بالفعل.', 'رمز الدور'],
    ['a used Arabic name', 409, 'Role.DuplicateNameAr', undefined, 'يوجد دور آخر بهذا الاسم العربي. اختر اسمًا مختلفًا.', 'اسم الدور'],
    ['a missing Arabic name', 400, 'Validation.General', 'NameAr', 'اسم الدور بالعربية مطلوب.', 'اسم الدور'],
    ['a code that is too long', 400, 'Validation.General', 'Name', 'الرمز أطول من المسموح.', 'رمز الدور'],
    ['a description that is too long', 400, 'Validation.General', 'Description', 'الوصف أطول من المسموح.', 'الوصف'],
  ])('%s that the server refuses is said in its words beside its own field only, and nothing is read for it', async (_, status, title, key, text, label) => {
    const { press, sent, refuse, wrong, server, alert } = await filled();
    await press('حفظ الدور');
    const reads = server.listReads;
    await refuse(sent('POST', '/api/roles'), text, title, { [key ?? title]: [text] }, status);
    const said = Object.fromEntries(['اسم الدور', 'الوصف', 'رمز الدور'].map((l) => [l, wrong(l)]));
    expect(said).toEqual({ 'اسم الدور': '', الوصف: '', 'رمز الدور': '', [label]: text });
    expect(alert()).toBe('');
    expect(server.listReads).toBe(reads);
  });

  it('takes no more than the server does in each field', async () => {
    const { press, field } = await open('/roles');
    await press('دور جديد');
    expect(['اسم الدور', 'الوصف', 'رمز الدور'].map((l) => field(l).getAttribute('maxlength'))).toEqual(['100', '500', '256']);
  });

  it('a used name is said also when the page is left while the names are compared', async () => {
    const { button, server, go, toasts, nothingSent } = await filled();
    server.roles = [...ROLES, role({ id: 'r-other', name: 'Other', nameAr: 'محاسب مساعد' })];
    button('حفظ الدور')!.click();
    await go('/roles/r-own');
    expect(toasts()).toEqual(['يوجد دور بهذا الاسم.']);
    nothingSent();
  });

  it('a new role whose page was left while it was made is still told of, and stands in the list', async () => {
    const { press, sent, go, answer, server, listed, toasts } = await filled();
    await press('حفظ الدور');
    const create = sent('POST', '/api/roles');
    await go('/roles/r-own');
    await go('/roles');
    server.roles = [...ROLES, NEW];
    await answer(create, { id: 'r-new' });
    expect(listed('JuniorAccountant')).toBe('محاسب مساعد');
    expect(toasts()).toEqual(['حُفظ الدور.']);
  });

  it('leaving asks before it drops what was typed, and the next opening is empty', async () => {
    const { press, says, field, windows } = await filled();
    await press('إلغاء');
    expect(says()).toContain('تجاهل التغييرات؟');
    await press('تجاهل');
    expect(windows()).toHaveLength(0);
    await press('دور جديد');
    expect(field('اسم الدور').value).toBe('');
  });
});

/** The same work from the side window and from the role's page. */
describe.each([
  ['the side window', '/roles?open=', true],
  ['the page', '/roles/', false],
])('editing and deleting a role, from %s', (_, at, inWindow) => {
  it('the name and the description are edited; the code is shown as fixed and sent as it was', async () => {
    const { press, labels, field, title, says, type, sent, answer, root, server, listed } = await open(`${at}r-acc`);
    await press('تعديل الاسم والوصف');
    expect(title()).toBe('تعديل الاسم والوصف');
    expect(labels()).toEqual(['اسم الدور', 'الوصف']);
    expect([field('اسم الدور').value, field('الوصف').value]).toEqual(['محاسب', 'القيود اليومية']);
    expect(says()).toContain('رمز الدور Accountant لا يتغير.');
    await type('اسم الدور', 'محاسب أول');
    await type('الوصف', '');
    await press('حفظ الدور');
    const update = sent('PUT', '/api/roles/r-acc');
    expect(update.request.body).toEqual({ name: 'Accountant', nameAr: 'محاسب أول', description: null });
    server.roles = [{ ...ACCOUNTANT, nameAr: 'محاسب أول', description: null }, OWN, ADMIN_ROLE];
    await answer(update, null);
    // The role is back, with its new name.
    expect(inWindow ? title() : root.querySelector('h1')!.textContent!.trim()).toBe('محاسب أول');
    if (inWindow) expect(listed('Accountant')).toBe('محاسب أول');
  });

  it('another role\'s name is refused, its own is not', async () => {
    const { press, type, wrong, nothingSent, sent } = await open(`${at}r-acc`);
    await press('تعديل الاسم والوصف');
    await type('اسم الدور', 'منسق المتطوعين');
    await press('حفظ الدور');
    expect(wrong('اسم الدور')).toBe('يوجد دور بهذا الاسم.');
    nothingSent();
    await type('اسم الدور', 'محاسب');
    await press('حفظ الدور');
    expect(sent('PUT', '/api/roles/r-acc').request.body).toMatchObject({ nameAr: 'محاسب' });
  });

  it('a name it already shares with another role does not stop an edit that leaves the name as it is', async () => {
    const { press, type, wrong, sent, nothingSent, server } = await open(`${at}r-acc`);
    server.roles = [ACCOUNTANT, { ...OWN, nameAr: 'محاسب' }, ADMIN_ROLE];
    await press('تعديل الاسم والوصف');
    await type('الوصف', 'وصف جديد');
    await type('اسم الدور', ' محاسب ');
    await press('حفظ الدور');
    expect(wrong('اسم الدور')).toBe('');
    const update = sent('PUT', '/api/roles/r-acc');
    expect(update.request.body).toEqual({ name: 'Accountant', nameAr: 'محاسب', description: 'وصف جديد' });
    update.flush({ title: 'Role.X', status: 409, detail: 'x' }, { status: 409, statusText: 'x' });
    // A new name is still compared with the others.
    await type('اسم الدور', 'مدير النظام');
    await press('حفظ الدور');
    expect(wrong('اسم الدور')).toBe('يوجد دور بهذا الاسم.');
    nothingSent();
  });

  it('a refused edit stays open and shows the server\'s reason', async () => {
    const { press, sent, refuse, alert, title } = await open(`${at}r-acc`);
    await press('تعديل الاسم والوصف');
    await press('حفظ الدور');
    await refuse(sent('PUT', '/api/roles/r-acc'), 'الاسم أطول من المسموح.');
    expect(alert()).toBe('الاسم أطول من المسموح.');
    expect(title()).toBe('تعديل الاسم والوصف');
  });

  it.each([
    ['a used Arabic name', 409, 'Role.DuplicateNameAr', undefined, 'يوجد دور آخر بهذا الاسم العربي. اختر اسمًا مختلفًا.', 'nameAr'],
    ['a missing Arabic name', 400, 'Validation.General', 'NameAr', 'اسم الدور بالعربية مطلوب.', 'nameAr'],
    ['a used code', 409, 'Role.DuplicateName', undefined, 'يوجد دور بهذا الاسم بالفعل.', 'code'],
    ['a code that is fixed', 409, 'Role.DefaultRoleCodeIsFixed', undefined, 'لا يمكن تغيير الاسم الرمزي لدور افتراضي. يمكن تعديل اسمه العربي ووصفه فقط.', 'code'],
  ])('%s that the server refuses is said in its words beside its own field only, and nothing is read for it', async (_, status, title, key, text, place) => {
    const { press, sent, refuse, wrong, code, server } = await open(`${at}r-acc`);
    await press('تعديل الاسم والوصف');
    await press('حفظ الدور');
    const reads = server.listReads;
    await refuse(sent('PUT', '/api/roles/r-acc'), text, title, { [key ?? title]: [text] }, status);
    expect(wrong('اسم الدور')).toBe(place === 'nameAr' ? text : '');
    expect(wrong('الوصف')).toBe('');
    expect(code()).toBe(place === 'code' ? `رمز الدور Accountant لا يتغير. ${text}` : 'رمز الدور Accountant لا يتغير.');
    expect(server.listReads).toBe(reads);
  });

  it('takes no more than the server does in each field', async () => {
    const { press, field } = await open(`${at}r-acc`);
    await press('تعديل الاسم والوصف');
    expect(['اسم الدور', 'الوصف'].map((l) => field(l).getAttribute('maxlength'))).toEqual(['100', '500']);
  });

  it('an edit with no answer may have been saved: it says so, and the role is read again under what was typed', async () => {
    const { press, type, sent, lose, alert, field, server, title, heading, says } = await open(`${at}r-acc`);
    await press('تعديل الاسم والوصف');
    await type('اسم الدور', 'محاسب أول');
    await press('حفظ الدور');
    server.roles = [{ ...ACCOUNTANT, nameAr: 'محاسب رئيسي' }, OWN, ADMIN_ROLE];
    await lose(sent('PUT', '/api/roles/r-acc'));
    expect(alert()).toContain('انقطع الاتصال قبل وصول الرد، وقد يكون حفظ الدور تم.');
    expect(field('اسم الدور').value).toBe('محاسب أول');
    expect(title()).toBe('تعديل الاسم والوصف');
    expect(inWindow ? says() : heading()).toContain('محاسب رئيسي');
  });

  it('a role that someone else changed meanwhile: it says so in the server\'s words, keeps what was typed, and is sent again on the role as it is now', async () => {
    const { press, type, sent, refuse, alert, field, server, title } = await open(`${at}r-acc`);
    const stale = 'تغيّر هذا الدور بعد أن فتحته، فلم يُحفظ شيء. راجعه كما هو الآن ثم أعد المحاولة.';
    await press('تعديل الاسم والوصف');
    await type('اسم الدور', 'محاسب أول');
    await press('حفظ الدور');
    const update = sent('PUT', '/api/roles/r-acc');
    expect(update.request.headers.get('If-Match')).toBe('"0"');
    server.roles = [{ ...ACCOUNTANT, version: 'theirs', description: 'وصف كتبه غيري' }, OWN, ADMIN_ROLE];
    await refuse(update, stale, 'Role.Stale');
    expect(alert()).toBe(stale);
    expect(title()).toBe('تعديل الاسم والوصف');
    // The description was not typed here, so the other person's stands and is not undone.
    expect([field('اسم الدور').value, field('الوصف').value]).toEqual(['محاسب أول', 'وصف كتبه غيري']);
    await press('حفظ الدور');
    const again = sent('PUT', '/api/roles/r-acc');
    expect(again.request.headers.get('If-Match')).toBe('"theirs"');
    expect(again.request.body).toEqual({ name: 'Accountant', nameAr: 'محاسب أول', description: 'وصف كتبه غيري' });
  });

  it('a second edit names the version the first one made, and starts from its words, also when the role can not be read again', async () => {
    const { press, type, sent, field, server, settle } = await open(`${at}r-acc`);
    await press('تعديل الاسم والوصف');
    await type('اسم الدور', 'محاسب أول');
    await press('حفظ الدور');
    server.roleFails = 'الخادم مشغول الآن.';
    sent('PUT', '/api/roles/r-acc').flush(null, { headers: { ETag: '"mine"' } });
    await settle();
    await press('تعديل الاسم والوصف');
    expect(field('اسم الدور').value).toBe('محاسب أول');
    await type('الوصف', 'وصف جديد');
    await press('حفظ الدور');
    const second = sent('PUT', '/api/roles/r-acc');
    expect(second.request.headers.get('If-Match')).toBe('"mine"');
    expect(second.request.body).toEqual({ name: 'Accountant', nameAr: 'محاسب أول', description: 'وصف جديد' });
  });

  it('a deletion with no answer may be done: it says so, and a role that is gone by then says that', async () => {
    const { press, sent, lose, alert, server, root } = await open(`${at}r-own`);
    await press('حذف الدور');
    await press('حذف الدور');
    await lose(sent('DELETE', '/api/roles/r-own'));
    expect(alert()).toContain('وقد يكون حذف الدور تم.');
    await press('حذف الدور');
    server.roles = [ACCOUNTANT, ADMIN_ROLE];
    await lose(sent('DELETE', '/api/roles/r-own'));
    expect(root.querySelector('[data-testid="role-missing"]')?.textContent).toContain('هذا الدور غير موجود.');
  });

  it('an edit left while it ran still brings the list up to date, and says that it is saved', async () => {
    const { press, type, sent, answer, go, server, listed, toasts } = await open(`${at}r-acc`);
    await press('تعديل الاسم والوصف');
    await type('اسم الدور', 'محاسب أول');
    await press('حفظ الدور');
    const update = sent('PUT', '/api/roles/r-acc');
    await go('/roles');
    expect(listed('Accountant')).toBe('محاسب');
    server.roles = [{ ...ACCOUNTANT, nameAr: 'محاسب أول' }, OWN, ADMIN_ROLE];
    await answer(update, null);
    expect(listed('Accountant')).toBe('محاسب أول');
    expect(toasts()).toEqual(['حُفظ الدور.']);
  });

  it('so does a deletion', async () => {
    const { press, sent, answer, go, server, listed, toasts } = await open(`${at}r-own`);
    await press('حذف الدور');
    await press('حذف الدور');
    const deletion = sent('DELETE', '/api/roles/r-own');
    await go('/roles');
    expect(listed('Volunteers')).toBe('منسق المتطوعين');
    server.roles = [ACCOUNTANT, ADMIN_ROLE];
    await answer(deletion, null);
    expect(listed('Volunteers')).toBe('');
    expect(toasts()).toEqual(['حُذف الدور.']);
  });

  it('a change left while it ran reaches the role\'s page opened meanwhile', async () => {
    const { press, type, sent, answer, go, server, heading, root } = await open(`${at}r-own`);
    await press('تعديل الاسم والوصف');
    await type('اسم الدور', 'منسق أول');
    await press('حفظ الدور');
    const update = sent('PUT', '/api/roles/r-own');
    await go('/roles');
    await press('دور جديد');
    await press('إلغاء');
    await go('/roles/r-own');
    expect(heading()).toBe('منسق المتطوعين');
    server.roles = [ACCOUNTANT, { ...OWN, nameAr: 'منسق أول' }, ADMIN_ROLE];
    await answer(update, null);
    expect(heading()).toBe('منسق أول');
    await go(`${at}r-own`);
    await press('حذف الدور');
    await press('حذف الدور');
    const deletion = sent('DELETE', '/api/roles/r-own');
    await go('/roles');
    await go('/roles/r-own');
    server.roles = [ACCOUNTANT, ADMIN_ROLE];
    await answer(deletion, null);
    expect(root.querySelector('[data-testid="role-missing"]')?.textContent).toContain('هذا الدور غير موجود.');
  });

  it('a refusal that comes after the window was left is still said', async () => {
    const { press, sent, refuse, go, toasts } = await open(`${at}r-own`);
    await press('حذف الدور');
    await press('حذف الدور');
    const deletion = sent('DELETE', '/api/roles/r-own');
    await go('/roles');
    await refuse(deletion, 'للدور عضو أُضيف الآن.');
    expect(toasts()).toEqual(['للدور عضو أُضيف الآن.']);
    await go(`${at}r-own`);
    await press('تعديل الاسم والوصف');
    await press('حفظ الدور');
    const update = sent('PUT', '/api/roles/r-own');
    await go('/roles');
    await refuse(update, 'الاسم أطول من المسموح.');
    expect(toasts()).toEqual(['للدور عضو أُضيف الآن.', 'الاسم أطول من المسموح.']);
  });

  it('an empty role the association added is deleted after a question, and the list no longer has it', async () => {
    const { press, title, says, nothingSent, sent, answer, url, server, listed, windows, toasts } = await open(`${at}r-own`);
    await press('حذف الدور');
    expect(title()).toBe('حذف دور «منسق المتطوعين»');
    expect(says()).toContain('يُحذف نهائيًا، ولا يمكن التراجع.');
    nothingSent();
    await press('حذف الدور');
    const gone = sent('DELETE', '/api/roles/r-own');
    server.roles = [ACCOUNTANT, ADMIN_ROLE];
    await answer(gone, null);
    expect(url()).toBe('/roles');
    expect(windows()).toHaveLength(0);
    expect([listed('Volunteers'), listed('Accountant')]).toEqual(['', 'محاسب']);
    expect(toasts()).toEqual(['حُذف الدور.']);
  });

  it('a role with members is not deleted, and the window says why', async () => {
    const { press, says, button, nothingSent } = await open(`${at}r-own`, { members: [MEMBER] });
    await press('حذف الدور');
    expect(says()).toContain('للدور أعضاء (1). انقلهم إلى دور آخر قبل حذفه.');
    expect(button('حذف الدور')).toBeUndefined();
    await press('إغلاق');
    nothingSent();
  });

  it('a refused deletion stays open and shows the server\'s reason; a new question starts without it', async () => {
    const { press, sent, refuse, alert, title } = await open(`${at}r-own`);
    await press('حذف الدور');
    await press('حذف الدور');
    await refuse(sent('DELETE', '/api/roles/r-own'), 'للدور عضو أُضيف الآن.');
    expect(alert()).toBe('للدور عضو أُضيف الآن.');
    await press('رجوع');
    await press('حذف الدور');
    expect(title()).toBe('حذف دور «منسق المتطوعين»');
    expect(alert()).toBe('');
  });

  it.each([
    ['a default role has no delete button', 'r-acc', ADMIN, [true, false]],
    ['who may only edit has no delete button', 'r-own', [...READER, 'Identity.Roles.Update'], [true, false]],
    ['who may only delete has no edit button', 'r-own', [...READER, 'Identity.Roles.Delete'], [false, true]],
    ['who only reads has neither', 'r-own', READER, [false, false]],
  ])('%s', async (_name, id, held, expected) => {
    const { button } = await open(`${at}${id}`, { held });
    expect([!!button('تعديل الاسم والوصف'), !!button('حذف الدور')]).toEqual(expected);
  });
});

describe('the edit inside a role\'s side window', () => {
  it('takes the place of the role, and «رجوع» brings it back with the focus on its button', async () => {
    const { press, title, windows, url } = await open('/roles?open=r-acc');
    await press('تعديل الاسم والوصف');
    expect(windows()).toHaveLength(1);
    await press('رجوع');
    expect(title()).toBe('محاسب');
    expect(document.activeElement?.textContent?.trim()).toBe('تعديل الاسم والوصف');
    expect(url()).toBe('/roles?open=r-acc');
  });

  it.each([
    ['«رجوع»', 'رجوع', 'محاسب'],
    ['«إلغاء»', 'إلغاء', 'محاسب'],
    ['Escape', null, 'محاسب'],
    ['✕', 'إغلاق', ''],
  ])('%s asks before it drops what was typed, and drops it only then', async (_, way, after) => {
    const { root, press, type, title, field, settle, windows } = await open('/roles?open=r-acc');
    document.body.append(root);
    const leave = async (): Promise<void> => {
      if (way) return press(way);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await settle();
    };
    await press('تعديل الاسم والوصف');
    await type('اسم الدور', 'محاسب أول');
    expect(TestBed.inject(TypedWork).any()).toBe(true);
    await leave();
    expect(title()).toBe('تغييرات لم تُحفظ');
    await press('متابعة التعديل');
    expect(title()).toBe('تعديل الاسم والوصف');
    expect(field('اسم الدور').value).toBe('محاسب أول');
    await leave();
    await press('تجاهل التغييرات');
    expect(windows()).toHaveLength(after ? 1 : 0);
    if (!after) return;
    expect(title()).toBe(after);
    expect(document.activeElement?.textContent?.trim()).toBe('تعديل الاسم والوصف');
  });

  it('when the role can not be read again after a save, it stays with what the server says', async () => {
    const { press, sent, answer, server, title, says } = await open('/roles?open=r-acc');
    await press('تعديل الاسم والوصف');
    await press('حفظ الدور');
    server.roleFails = 'الخادم مشغول الآن.';
    await answer(sent('PUT', '/api/roles/r-acc'), null);
    expect(title()).toBe('محاسب');
    expect(says()).toContain('الخادم مشغول الآن.');
  });

  it('another role starts with its own words, whatever was typed for the last one', async () => {
    const { press, type, field, go } = await open('/roles?open=r-acc');
    await press('تعديل الاسم والوصف');
    await type('اسم الدور', 'محاسب أول');
    await go('/roles?open=r-own');
    await press('تعديل الاسم والوصف');
    expect(field('اسم الدور').value).toBe('منسق المتطوعين');
  });
});
