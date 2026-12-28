import { InteractivityChecker } from '@angular/cdk/a11y';
import { HttpBackend, type HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLOSE_PROGRAM } from '@core/nav/close-program';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { PermissionService } from '@core/permissions/permission.service';
import { LEGACY_ROUTES } from '@core/router/legacy-routes';
// The pages' own chunks, loaded with this file: a test then times no download, only the window.
import '@features/departments/page/departments-page';
import '@features/employees/list/employees-list';
import '@features/employees/profile/employee-profile-page';
import '@features/identity/audit-log/audit-log-page';
import '@features/identity/password-policy/password-policy-page';
import '@features/organization/letterhead-settings-page';
import '@features/permissions/everything/employee-everything';
import '@features/permissions/everything/employee-reach';
import '@features/permissions/exceptions/employee-exceptions';
import '@features/permissions/exceptions/expiring-exceptions';
import '@features/roles/list/roles-list';
import '@features/roles/page/role-page';
import { detailRoutes, hubRoutes } from './app.pages';

const ID = '0193a000-0000-7000-8000-000000000042';
const EMPLOYEE = {
  id: ID, employeeNumber: 'EMP_0004', firstNameAr: 'منى', lastNameAr: 'السيد', nationalId: '27205212310028', email: 'emp4@example.org', phoneNumber: null,
  departmentId: 'd1', departmentNameAr: 'الحسابات', hireDate: '2021-02-01', dateOfBirth: '1972-05-21', terminationDate: null, employmentStatus: 'Active',
  hasSystemAccess: true, mustChangePassword: false, notes: null, lockoutEnd: null, address: null, mayManage: true, canHoldRoles: true,
};
const ROLE = {
  id: ID, name: 'KPROOF_X', nameAr: 'منسق المتطوعين', description: null, isSystemRole: false, area: null, isDefault: false, matchesDefault: null, defaultPermissions: null,
  memberCount: 0, permissionCount: 0, permissions: [], effectivePermissions: [],
};
/** A default role that was changed: it can be restored. */
const CHANGED_ID = '0193a000-0000-7000-8000-000000000043';
const CHANGED = { ...ROLE, id: CHANGED_ID, name: 'LoansOfficer', nameAr: 'مسؤول القروض', area: 'Finance', isDefault: true, matchesDefault: false, defaultPermissions: ['Finance.Loans.View'] };
const HELD = { id: 'r1', name: 'Accountant', nameAr: 'محاسب', description: null, isSystemRole: true, mayGive: true };
const GIVABLE = { ...ROLE, id: 'r2', mayGive: true };
/** One exception of the person, which ends soon. */
const GIVEN = {
  permission: 'Finance.Loans.View', isGranted: true, overrideState: 'Granted', grantingRoles: [], grantingRoleNamesAr: [], expiresAt: '2999-01-01T21:59:59Z', isLapsed: false,
  reason: 'تغطية إجازة', madeByNameAr: 'سارة علي',
};
const ENDING = { employeeId: ID, permission: GIVEN.permission, isGranted: true, expiresAt: GIVEN.expiresAt, employeeNameAr: 'منى السيد', reason: GIVEN.reason };
const AUDIT = {
  id: 'a1', atUtc: '2026-12-24T08:42:00Z', action: 'Update', module: 'ben', entityName: 'Family', entityId: ID, actorId: 'e1', actorNameAr: 'منى علي',
  changedColumns: ['MembersCount'], oldValues: { MembersCount: 4 }, newValues: { MembersCount: 5 }, redacted: false, redactedLabel: null, requestMethod: null, requestPath: null,
};
const POLICY = { minLength: 8, requireUppercase: true, requireLowercase: true, requireDigit: true, requireSymbol: false, maxAgeDays: 0, historyCount: 3, modifiedAt: null, modifiedByNameAr: null };
const LETTERHEAD = { nameAr: 'جمعية رواد', nameLatin: null, ministryAr: null, ministryLatin: null, registrationNo: null, registrationYear: null, address: null, phone: null, isSaved: true, updatedAtUtc: null, signInLine1: null, signInLine2: null };

const answers = (signIn: boolean): Readonly<Record<string, unknown>> => ({
  '/api/employees': { items: [], totalCount: 0 },
  [`/api/employees/${ID}`]: { ...EMPLOYEE, hasSystemAccess: signIn, canHoldRoles: signIn },
  [`/api/employees/${ID}/roles`]: signIn ? [HELD] : [],
  [`/api/employees/${ID}/roles/r1/effect`]: { isHeld: true, permissions: [] },
  [`/api/employees/${ID}/permissions/map`]: { employeeId: ID, permissions: [GIVEN] },
  '/api/permissions/expiring': [ENDING],
  '/api/roles': [GIVABLE],
  [`/api/employees/${ID}/password-reset-with-generated-password`]: { password: 'Kp-1234-xyz' },
  [`/api/roles/${ID}`]: ROLE,
  [`/api/roles/${CHANGED_ID}`]: CHANGED,
  '/api/permissions/catalog': [{ permission: 'Finance.Loans.View', module: 'Finance', entity: 'Loans', action: 'View', labelAr: 'عرض القروض', isDangerous: false, impliedBy: null }],
  '/api/departments': [{ id: 'd1', code: 'ACC', nameAr: 'الحسابات', managerId: null, managerName: null, isActive: true, employeeCount: 1 }],
  '/api/audit': [AUDIT],
  '/api/settings/password-policy': POLICY,
  '/api/organization/letterhead': LETTERHEAD,
});

const words = (e: Element | null | undefined): string => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
const nameOf = (e: Element): string => e.getAttribute('aria-label') ?? words(e);

/** The real routes of the app with the real pages; only the server is answered here. */
async function start(url: string, signIn = true, me = 'me') {
  const known = answers(signIn);
  const handle = (r: HttpRequest<unknown>) => of(new HttpResponse({ body: known[r.url] ?? [] }));
  // jsdom lays nothing out, so the focus trap is told what can take the focus.
  const focusable = (el: HTMLElement): boolean => !(el as HTMLButtonElement).disabled && el.tabIndex >= 0;
  TestBed.configureTestingModule({
    providers: [
      provideRouter([...LEGACY_ROUTES, ...hubRoutes(), ...detailRoutes(), { path: 'login', children: [] }]),
      provideHttpClient(),
      { provide: HttpBackend, useValue: { handle } },
      { provide: CLOSE_PROGRAM, useValue: { open: () => undefined } },
      { provide: PermissionService, useValue: { employeeId: signal(me), has: () => true, hasAny: () => true } },
      { provide: NavBadgeService, useValue: { count: () => null } },
      { provide: InteractivityChecker, useValue: { isFocusable: focusable, isTabbable: focusable, isVisible: () => true, isDisabled: () => false } },
    ],
  });
  const harness = await RouterTestingHarness.create(url);
  const root = harness.fixture.nativeElement as HTMLElement;
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    harness.detectChanges();
  };
  const find = async (selector: string, name?: string): Promise<HTMLElement> => {
    let found: HTMLElement | undefined;
    await vi.waitFor(
      async () => {
        await settle();
        found = [...root.querySelectorAll<HTMLElement>(selector)].find((e) => !name || nameOf(e) === name);
        if (!found) throw new Error(`no ${name ?? selector} among ${[...root.querySelectorAll('button')].map(nameOf).join(' | ')}`);
      },
      { timeout: 8000, interval: 20 },
    );
    return found!;
  };
  /** As a browser does it: the pressed control has the focus, then it acts. */
  const press = async (selector: string, name?: string): Promise<HTMLElement> => {
    const control = await find(selector, name);
    control.focus();
    control.click();
    await settle();
    return control;
  };
  const escape = async (): Promise<void> => {
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await settle();
  };
  const windows = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('[role="dialog"]')];
  return { root, press, find, escape, windows, titles: () => windows().map((w) => words(w.querySelector('h2'))) };
}

const CENTRED = '.ams-dialog, .ams-confirm-dialog, .ams-reason-dialog, .ams-wizard';
const FILE = `/employees/${ID}`;
const ACCESS = `/employees/${ID}?tab=access`;
const EXCEPTIONS = `/employees/${ID}?tab=exceptions`;
const ROLE_PAGE = `/roles/${ID}`;
const CHANGED_PAGE = `/roles/${CHANGED_ID}`;
/** Presses the role's one permission: a change that waits. */
const TICK = [['[data-testid^="permission-row-"] input']] as const;

interface HrWindow {
  readonly title: string;
  readonly url: string;
  /** The button that opens it (or the link, with `link`); without a name, the first row of the table. */
  readonly opener?: string;
  readonly link?: true;
  /** The tab it is on in the employee's window. */
  readonly tab?: string;
  /** Pressed first, as `[selector, name]`. */
  readonly first?: readonly (readonly [string, string?])[];
  readonly signIn?: boolean;
}

/** Steps of the employee: on the page each opens a window; in the employee's window it takes the place of the file. */
const STEPS: readonly HrWindow[] = [
  { title: 'منح الدخول', url: ACCESS, opener: 'منح الدخول', signIn: false },
  { title: 'إعادة تعيين كلمة المرور', url: ACCESS, opener: 'إعادة تعيين كلمة المرور' },
  { title: 'إسناد دور', url: ACCESS, opener: 'إسناد دور' },
  { title: 'كل ما يستطيع فعله', url: ACCESS, opener: 'عرضها كلها' },
  { title: 'كل ما يستطيع فعله', url: EXCEPTIONS, opener: 'عرضها كلها', tab: 'الصلاحيات الخاصة' },
];
const ON_THE_FILE: readonly HrWindow[] = [
  { title: 'إلغاء الدخول', url: ACCESS, opener: 'إلغاء الدخول' },
  { title: 'إزالة دور «محاسب»', url: ACCESS, opener: 'إزالة دور محاسب' },
  { title: 'استثناء جديد', url: EXCEPTIONS, opener: 'استثناء جديد', tab: 'الصلاحيات الخاصة' },
  { title: 'إلغاء الاستثناء', url: EXCEPTIONS, opener: 'إلغاء الاستثناء: عرض القروض', tab: 'الصلاحيات الخاصة' },
];
/** The list's filter, its notice and the new employee; the employee's page; the roles; the log's two. */
const WINDOWS: readonly HrWindow[] = [
  { title: 'تصفية الموظفين', url: '/employees', opener: 'تصفية' },
  { title: 'استثناءات تنتهي قريبًا', url: '/employees', opener: 'عرض' },
  { title: 'موظف جديد', url: '/employees', opener: 'موظف جديد' },
  { title: 'تعديل البيانات', url: FILE, opener: 'تعديل البيانات' },
  { title: 'الرقم الوظيفي والرقم القومي', url: FILE, opener: 'تغيير الرقم الوظيفي أو القومي' },
  { title: 'تغيير الحالة', url: FILE, opener: 'تغيير الحالة' },
  ...STEPS,
  ...ON_THE_FILE,
  { title: 'دور جديد', url: '/roles', opener: 'دور جديد' },
  { title: 'تعديل الاسم والوصف', url: ROLE_PAGE, opener: 'تعديل الاسم والوصف' },
  { title: 'حفظ صلاحيات «منسق المتطوعين»', url: ROLE_PAGE, opener: 'حفظ الصلاحيات', first: TICK },
  { title: 'تغييرات لم تُحفظ', url: ROLE_PAGE, opener: 'الأدوار والصلاحيات', link: true, first: TICK },
  { title: 'حذف دور «منسق المتطوعين»', url: ROLE_PAGE, opener: 'حذف الدور' },
  { title: 'استعادة الصلاحيات الافتراضية', url: CHANGED_PAGE, opener: 'استعادة الصلاحيات الافتراضية' },
  { title: 'تصفية السجل', url: '/settings?s=audit', opener: 'تصفية' },
  { title: 'أسرة', url: '/settings?s=audit' },
];

/** association_docs#171: the HR pages through the app's own routes. */
describe('the windows of the HR pages', () => {
  beforeEach(() => {
    localStorage.clear();
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  });
  afterEach(() => TestBed.resetTestingModule());

  it.each(WINDOWS)('«$title» opens at the side, resizes, takes the focus, and gives it back on Escape', async ({ title, url, opener, link, first = [], signIn }) => {
    const { root, press, escape, windows, titles } = await start(url, signIn);
    for (const step of first) await press(...step);
    expect(windows()).toHaveLength(0);
    const control = await (opener ? press(link ? 'a' : 'button', opener) : press('[data-row-id]'));
    expect(titles()).toEqual([title]);
    expect(windows()[0].classList).toContain('ams-drawer');
    expect(root.querySelector(CENTRED)).toBeNull();
    expect(windows()[0].querySelector('[role="separator"][aria-label="تغيير عرض النافذة"]')).not.toBeNull();
    expect(windows()[0].contains(document.activeElement)).toBe(true);
    await escape();
    expect(windows()).toHaveLength(0);
    expect(document.activeElement).toBe(control);
  });

  it.each(ON_THE_FILE)('over the employee\'s window, Escape closes only «$title» and the focus is back on its button', async ({ title, opener, tab = 'الدخول والأدوار', signIn }) => {
    const { root, press, escape, titles } = await start(`/employees?open=${ID}`, signIn);
    await press('[role="tab"]', tab);
    const control = await press('button', opener);
    expect(titles()).toEqual(['منى السيد', title]);
    expect(root.querySelector(CENTRED)).toBeNull();
    await escape();
    expect(titles()).toEqual(['منى السيد']);
    expect(document.activeElement).toBe(control);
    await escape();
    expect(titles()).toEqual([]);
  });

  it.each(STEPS)('in the employee\'s window, «$title» takes the place of the file, and Escape closes only it, back to its button', async ({ title, opener, tab = 'الدخول والأدوار', signIn }) => {
    const { root, press, escape, windows, titles } = await start(`/employees?open=${ID}`, signIn);
    await press('[role="tab"]', tab);
    const control = await press('button', opener);
    expect(titles()).toEqual([title]);
    expect(windows()[0].classList).toContain('ams-drawer');
    expect(root.querySelector(CENTRED)).toBeNull();
    expect(windows()[0].contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(control);
    await escape();
    expect(titles()).toEqual(['منى السيد']);
    expect(document.activeElement).toBe(control);
    await escape();
    expect(titles()).toEqual([]);
  });

  it.each([
    ['the menu, from the list', `/employees?open=${ID}`, '/roles'],
    ['a link that only closes the window', `/employees?open=${ID}`, '/employees'],
    ['the menu, from the page', FILE, '/employees'],
  ])('one\'s own new password is not lost to %s', async (_, from, to) => {
    const { root, press, titles } = await start(from, true, ID);
    await press('[role="tab"]', 'الدخول والأدوار');
    await press('button', 'إعادة تعيين كلمة المرور');
    await press('button', 'إعادة التعيين');
    await TestBed.inject(Router).navigateByUrl(to);
    expect(TestBed.inject(Router).url.startsWith(from)).toBe(true);
    const back = 'العودة إلى كلمة المرور';
    await press('button', back);
    expect(titles()).toEqual(['أُعيد تعيين كلمة المرور']);
    expect(words(root)).toContain('Kp-1234-xyz');
    await press('button', 'الانتقال إلى صفحة الدخول');
    expect(TestBed.inject(Router).url).toBe('/login');
  });

  it.each([
    ['حذف دور «منسق المتطوعين»', ID, 'حذف الدور', 'منسق المتطوعين'],
    ['استعادة الصلاحيات الافتراضية', CHANGED_ID, 'استعادة الصلاحيات الافتراضية', 'مسؤول القروض'],
  ])('over a role\'s window, Escape closes only «%s» and the focus is back on its button', async (title, id, opener, role) => {
    const { root, press, escape, titles } = await start(`/roles?open=${id}`);
    const control = await press('button', opener);
    expect(titles()).toEqual([role, title]);
    expect(root.querySelector(CENTRED)).toBeNull();
    await escape();
    expect(titles()).toEqual([role]);
    expect(document.activeElement).toBe(control);
  });

  it('in a role\'s window, «تعديل الاسم والوصف» takes the place of the role, and Escape comes back to it', async () => {
    const { root, press, escape, windows, titles } = await start(`/roles?open=${ID}`);
    await press('button', 'تعديل الاسم والوصف');
    expect(titles()).toEqual(['تعديل الاسم والوصف']);
    expect(windows()[0].classList).toContain('ams-drawer');
    expect(root.querySelector(CENTRED)).toBeNull();
    await escape();
    expect(titles()).toEqual(['منسق المتطوعين']);
    // The foot is drawn anew: the same button by its name.
    expect(nameOf(document.activeElement!)).toBe('تعديل الاسم والوصف');
  });

  it.each([
    ['قسم جديد', 'قسم جديد'],
    ['تعديل', 'تعديل القسم'],
    ['تعيين مدير', 'تعيين مدير القسم'],
  ])('«الأقسام» is as it was: «%s» opens «%s» in the centre', async (opener, title) => {
    const { root, press, escape, windows, titles } = await start('/departments');
    await press('button', opener);
    expect(titles()).toEqual([title]);
    expect(windows()[0].matches('.ams-dialog')).toBe(true);
    expect(root.querySelector('.ams-drawer')).toBeNull();
    await escape();
    expect(windows()).toHaveLength(0);
  });

  it.each([
    ['كلمة المرور', '/settings?s=password-policy', 'أقل عدد حروف', '9'],
    ['بيانات الجمعية', '/settings?s=letterhead', 'الهاتف', '0100'],
  ])('«%s», beside the log, is as it was: it asks in the centre before something typed is left', async (_, url, label, value) => {
    const { root, press, find, windows, titles } = await start(url);
    const field = root.querySelector<HTMLInputElement>(`#${(await find('label', label)).getAttribute('for')}`)!;
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await press('button', 'سجل التغييرات');
    expect(titles()).toEqual(['تغييرات لم تُحفظ']);
    expect(windows()[0].querySelector('.ams-confirm-dialog')).not.toBeNull();
    expect(root.querySelector('.ams-drawer')).toBeNull();
  });
});

/** What a saved link of these pages still opens, through the app's own redirects. */
describe('the old addresses of the HR pages', () => {
  beforeEach(() => {
    localStorage.clear();
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  });
  afterEach(() => TestBed.resetTestingModule());

  it.each<readonly [url: string, path: string, heading: string, window: string | null]>([
    ['/permissions', '/employees', 'الموظفون', null],
    ['/employees?tab=permissions', '/employees', 'الموظفون', null],
    [`/permissions?open=${ID}`, '/employees', 'الموظفون', 'منى السيد'],
    [`/employees?tab=permissions&open=${ID}`, '/employees', 'الموظفون', 'منى السيد'],
    [`/employees?tab=list&open=${ID}`, '/employees', 'الموظفون', 'منى السيد'],
    [`/employees?open=${ID}`, '/employees', 'الموظفون', 'منى السيد'],
    ['/employees?new=1', '/employees', 'الموظفون', 'موظف جديد'],
    ['/employees?tab=list&new=1', '/employees', 'الموظفون', 'موظف جديد'],
    [`/employees/${ID}`, `/employees/${ID}`, 'منى السيد', null],
    ['/roles', '/roles', 'الأدوار والصلاحيات', null],
    [`/roles?open=${ID}`, '/roles', 'الأدوار والصلاحيات', 'منسق المتطوعين'],
    [`/roles/${ID}`, `/roles/${ID}`, 'منسق المتطوعين', null],
    ['/departments', '/departments', 'الأقسام', null],
  ])('%s opens %s, «%s»', async (from, path, heading, title) => {
    const { root, find, titles } = await start(from);
    await vi.waitFor(async () => {
      await find('h1');
      expect([...root.querySelectorAll('h1')].map(words)).toEqual([heading]);
      expect(titles()).toEqual(title ? [title] : []);
    }, 4000);
    expect(TestBed.inject(Router).url.split('?')[0]).toBe(path);
  });
});
