import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, type TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, input, output, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { ToastBus } from '@util/toast-bus';
import { EmployeeCreateForm } from '../create/employee-create-form';
import type { DepartmentSummary, EmployeeListItem } from '../models/employee.model';
import { EmployeeRecord } from '../record/employee-record';
import { EmployeesListPage } from './employees-list';

@Component({ selector: 'app-employee-create-form', template: 'النموذج' })
class FormStub {
  readonly compact = input(false);
  readonly created = output<string>();
  readonly submitting = (): boolean => false;
}

@Component({ selector: 'app-employee-record', template: '', host: { '[attr.data-id]': 'employeeId()', '[attr.data-tab]': 'startTab()', '[attr.data-step]': 'startStep()' } })
class RecordStub {
  readonly employeeId = input<string | null>(null);
  readonly startTab = input<string | null>(null);
  readonly startStep = input<string | null>(null);
  readonly closed = output<void>();
  readonly changed = output<void>();
}

const person = (n: number, over: Partial<EmployeeListItem> = {}): EmployeeListItem => ({
  id: `e${n}`,
  employeeNumber: `EMP_000${n}`,
  fullNameAr: `موظف رقم ${n}`,
  departmentNameAr: 'الموارد البشرية',
  employmentStatus: 'Active',
  hasSystemAccess: true,
  hasRole: true,
  roleNamesAr: ['موظف'],
  lockoutEnd: null,
  mustChangePassword: false,
  exceptionEndsAt: null,
  mayManage: true,
  ...over,
});
const dept = (id: string, nameAr: string, employeeCount: number | null): DepartmentSummary => ({ id, code: id, nameAr, managerId: null, managerName: null, isActive: true, employeeCount });

const HR = ['HR.Employees.View', 'HR.Employees.Create', 'HR.Employees.AssignRoles', 'Identity.Roles.View'];
const ROWS = [person(1, { roleNamesAr: ['موظف', 'الموارد البشرية'] }), person(2, { hasRole: false, roleNamesAr: [], hasSystemAccess: false, employmentStatus: 'Suspended' })];
const DEPARTMENTS = [dept('d1', 'الموارد البشرية', 7), dept('d2', 'المالية', 0), dept('d3', 'خارج النطاق', null)];

async function open(held: readonly string[], { url = '/employees', rows = ROWS, departments = DEPARTMENTS } = {}) {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([{ path: 'employees', component: EmployeesListPage }]),
      { provide: PermissionService, useValue: { employeeId: signal('me'), has: (p: string) => held.includes(p) } },
    ],
  });
  TestBed.overrideComponent(EmployeesListPage, { remove: { imports: [EmployeeCreateForm, EmployeeRecord] }, add: { imports: [FormStub, RecordStub] } });
  const harness = await RouterTestingHarness.create(url);
  const http = TestBed.inject(HttpTestingController);
  const el = harness.routeNativeElement!.parentElement!;
  /** Every list read sent so far, as its query; the counts (a page of one) are answered and left out. No window can be measured here, so the
   * list that fits it reads the fewest rows, five. */
  const lists: string[] = [];
  const settle = async (answer = rows): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
      for (const r of http.match((q) => q.url === '/api/employees')) reply(r, answer);
      for (const r of http.match('/api/departments/lookup')) r.flush(departments);
    }
    harness.detectChanges();
  };
  const reply = (r: TestRequest, answer: readonly EmployeeListItem[]): void => {
    if (r.cancelled) return;
    const p = r.request.params;
    if (p.get('pageSize') === '1') {
      const total = p.get('status') === 'Active' ? 9 : p.get('status') === 'Suspended' ? 1 : p.get('hasSystemAccess') ? 6 : 12;
      r.flush({ items: [], totalCount: total });
      return;
    }
    lists.push(p.toString());
    r.flush({ items: answer, totalCount: answer.length });
  };
  await settle();
  const press = (name: string): HTMLElement => {
    const found = [...el.querySelectorAll<HTMLElement>('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').replace(/\s+/g, ' ').trim().startsWith(name));
    if (!found) throw new Error(`no button «${name}»`);
    found.click();
    return found;
  };
  return { el, http, lists, settle, press, text: () => (el.textContent ?? '').replace(/\s+/g, ' ') };
}

const heads = (el: HTMLElement): (string | undefined)[] => [...el.querySelectorAll('thead th')].map((h) => h.textContent?.trim());
const cells = (el: HTMLElement, row: number): (string | undefined)[] => [...el.querySelectorAll(`tbody tr:nth-child(${row}) td`)].map((c) => c.textContent?.replace(/\s+/g, ' ').trim());
const figure = (el: HTMLElement, name: string): HTMLButtonElement => [...el.querySelectorAll<HTMLButtonElement>('ams-stat-card button')].find((b) => b.textContent?.includes(name))!;
const listed = (el: HTMLElement): (string | undefined)[] => [...el.querySelectorAll('.ams-list__pick')].map((b) => b.textContent?.replace(/\s+/g, ' ').trim());

describe('EmployeesListPage', () => {
  beforeEach(() => {
    // ams-table asks for the width; jsdom has no matchMedia.
    window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
  });

  it('shows each person with the department, the roles, the sign-in and the status', async () => {
    const { el, lists, text } = await open(HR);
    expect(heads(el)).toEqual(['الموظف', 'القسم', 'الأدوار', 'الدخول', 'الحالة', 'المطلوب الآن']);
    expect(cells(el, 1).slice(1)).toEqual(['الموارد البشرية', 'موظف، الموارد البشرية', 'لديه دخول', 'نشط', '']);
    expect(cells(el, 2).slice(1)).toEqual(['الموارد البشرية', '—', 'بلا دخول', 'موقوف', '']);
    expect(cells(el, 1)[0]).toContain('EMP_0001');
    expect(text()).toContain('12 موظفًا');
    expect(lists).toHaveLength(1);
  });

  it('has no roles column, no create button and no department of others for a department manager', async () => {
    const { el, text } = await open(['HR.Employees.View'], { rows: [person(1, { roleNamesAr: null })], departments: [dept('d1', 'الفريق', 1), dept('d2', 'قسم آخر', null)] });
    expect(heads(el)).toEqual(['الموظف', 'القسم', 'الدخول', 'الحالة', 'المطلوب الآن']);
    expect(text()).not.toContain('موظف جديد');
    expect(listed(el)).toEqual(['كل الأقسام 12', 'الفريق 1']);
  });

  describe('a department manager, who may not read roles', () => {
    const MANAGER = ['HR.Employees.View'];

    it('has no role among the filters of «تصفية»', async () => {
      const { el, settle, press } = await open(MANAGER);
      press('تصفية');
      await settle();
      const labels = [...el.querySelectorAll('[role="dialog"] ams-field label')].map((l) => l.textContent?.replace(/\s+/g, ' ').trim());
      expect(labels).toHaveLength(2);
      expect(labels[0]).toContain('الحالة');
      expect(labels[1]).toContain('الدخول للنظام');
    });

    it('with a role in the address, reads the list without it, looks no role up and names no filter', async () => {
      for (const name of ['role', 'roleId']) {
        const { el, http, lists } = await open(MANAGER, { url: `/employees?${name}=r1` });
        expect(lists).toEqual(['page=0&pageSize=5']);
        http.expectNone((q) => q.url.startsWith('/api/roles'));
        expect(el.querySelector('[data-testid="facet-chips"]')).toBeNull();
        TestBed.resetTestingModule();
      }
    });
  });

  it('filters by a count, gives the list back on the second press, and has no count of departments', async () => {
    const { el, lists, settle, press, text } = await open(HR);
    expect([...el.querySelectorAll('ams-stat-card')].map((c) => c.querySelector('b')?.textContent)).toEqual(['9', '6', '1']);
    expect(text()).not.toContain('أقسام بلا مدير');
    for (const [name, query] of [
      ['على رأس العمل', 'status=Active'],
      ['لديهم دخول للنظام', 'hasSystemAccess=true'],
      ['موقوفون', 'status=Suspended'],
    ]) {
      press(name);
      await settle();
      expect(lists.at(-1)).toBe(`page=0&pageSize=5&${query}`);
      expect(figure(el, name).getAttribute('aria-pressed')).toBe('true');
      expect(el.querySelectorAll('ams-stat-card [aria-pressed="true"]')).toHaveLength(1);
    }
    press('موقوفون');
    await settle();
    expect(lists.at(-1)).toBe('page=0&pageSize=5');
    expect(el.querySelector('[data-testid="facet-chips"]')).toBeNull();
  });

  it('filters by a department and shows its people; an empty one shows 0', async () => {
    const { el, lists, settle, press } = await open(HR);
    expect(listed(el)).toEqual(['كل الأقسام 12', 'الموارد البشرية 7', 'المالية 0']);
    press('المالية');
    await settle();
    expect(lists.at(-1)).toBe('page=0&pageSize=5&departmentId=d2');
    expect(el.querySelector('.ams-list__pick.is-on')?.textContent).toContain('المالية');
  });

  it('applies «تصفية» only on «تطبيق», names each filter above the list and removes it there', async () => {
    const { el, lists, settle, press } = await open(HR);
    const choose = (label: string, value: string): void => {
      const field = [...el.querySelectorAll('ams-field')].find((f) => f.textContent?.includes(label))!;
      const select = field.querySelector('select')!;
      select.value = value;
      select.dispatchEvent(new Event('change'));
    };
    press('تصفية');
    await settle();
    choose('الحالة', 'Inactive');
    choose('الدخول للنظام', 'false');
    press('إلغاء');
    await settle();
    expect(lists).toHaveLength(1);

    press('تصفية');
    await settle();
    choose('الحالة', 'Inactive');
    choose('الدخول للنظام', 'false');
    press('تطبيق');
    await settle();
    expect(lists.at(-1)).toBe('page=0&pageSize=5&status=Inactive&hasSystemAccess=false');
    expect([...el.querySelectorAll('.ams-chip')].map((c) => c.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['الحالة:غير نشط', 'الدخول:بلا دخول']);
    press('إزالة غير نشط');
    await settle();
    expect(lists.at(-1)).toBe('page=0&pageSize=5&hasSystemAccess=false');
  });

  it('sends one search when the typing stops; an empty result offers «عرض الكل»', async () => {
    const { el, lists, settle, press, text } = await open(HR);
    const box = el.querySelector<HTMLInputElement>('[data-testid="employees-search"]')!;
    for (const typed of ['29', '2901', '29010 ']) {
      box.value = typed;
      box.dispatchEvent(new Event('input'));
    }
    await new Promise((r) => setTimeout(r, 350));
    await settle([]);
    expect(lists).toHaveLength(2);
    expect(lists.at(-1)).toBe('page=0&pageSize=5&searchText=29010');
    expect(text()).toContain('لا شيء في هذه القائمة');
    press('عرض الكل');
    await settle();
    expect(lists.at(-1)).toBe('page=0&pageSize=5');
    expect(el.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(box.value).toBe('');
  });

  it('says that the list failed and reads it again', async () => {
    const { el, http, settle, press, text } = await open(HR);
    press('موقوفون');
    TestBed.tick();
    http.expectOne((q) => q.url === '/api/employees' && q.params.get('pageSize') === '5').flush(null, { status: 500, statusText: 'x' });
    await settle();
    expect(text()).toContain('تعذّر تحميل قائمة الموظفين.');
    press('إعادة المحاولة');
    await settle();
    expect(el.querySelectorAll('tbody tr')).toHaveLength(2);
  });

  it('opens the person at the side from the row, the name and an older `?open=` link, and keeps the filters', async () => {
    const { el, settle, press } = await open(HR);
    press('موقوفون');
    await settle();
    el.querySelector<HTMLElement>('tbody tr')!.click();
    await settle();
    expect(TestBed.inject(Router).url).toBe('/employees?open=e1');
    expect(el.querySelector('app-employee-record')?.getAttribute('data-id')).toBe('e1');
    expect(figure(el, 'موقوفون').getAttribute('aria-pressed')).toBe('true');
    el.querySelector<HTMLElement>('[data-testid="employee-open-EMP_0002"]')!.click();
    await settle();
    expect(TestBed.inject(Router).url).toBe('/employees?open=e2');
    TestBed.resetTestingModule();
    const linked = await open(HR, { url: '/employees?open=e2' });
    expect(linked.el.querySelector('app-employee-record')?.getAttribute('data-id')).toBe('e2');
  });

  it('opens «موظف جديد» once with `?new=1` and leaves the address; nothing without the permission', async () => {
    const { el } = await open(HR, { url: '/employees?new=1' });
    expect(el.querySelector('[role="dialog"]')?.textContent).toContain('موظف جديد');
    expect(el.querySelector('app-employee-create-form')).not.toBeNull();
    expect(TestBed.inject(Router).url).toBe('/employees');
    TestBed.resetTestingModule();
    const without = await open(['HR.Employees.View'], { url: '/employees?new=1' });
    expect(without.el.querySelector('[role="dialog"]')).toBeNull();
    expect(TestBed.inject(Router).url).toBe('/employees');
  });

  describe('«المطلوب الآن»', () => {
    const MAY = [...HR, 'HR.Employees.Unlock', 'HR.Employees.AssignPermissions'];
    const LOCKED = { lockoutEnd: '2999-01-01T00:00:00Z' };
    const NO_ROLE = { hasRole: false, roleNamesAr: [] };
    /** Already 31/12 in Cairo. */
    const ENDING = { exceptionEndsAt: '2026-12-30T22:30:00Z' };
    const TEMPORARY = { mustChangePassword: true };
    const plain = (t: string | null | undefined): string => (t ?? '').replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
    /** The cell of the row: what it says, and its button. */
    const need = (el: HTMLElement, row = 1) => {
      const cell = el.querySelector(`tbody tr:nth-child(${row}) td:last-child`)!;
      const button = cell.querySelector('button');
      return { says: plain(cell.querySelector('strong')?.textContent), button: button && plain(button.textContent) };
    };
    /** The refusals a person reads (and hears), wherever they stand. */
    const refusals = (el: HTMLElement): string[] => [...el.querySelectorAll('[role="alert"]')].map((e) => plain(e.textContent));
    const sees = async (over: Partial<EmployeeListItem>, held: readonly string[] = MAY): Promise<{ says: string; button: string | null }> => {
      const seen = need((await open(held, { rows: [person(1, over)] })).el);
      TestBed.resetTestingModule();
      return seen;
    };

    it('says each need alone, with its button', async () => {
      expect(await sees(LOCKED)).toEqual({ says: 'الحساب مقفل', button: 'فك القفل' });
      expect(await sees(NO_ROLE)).toEqual({ says: 'دخول بلا دور', button: 'إسناد دور' });
      expect(await sees(ENDING)).toEqual({ says: 'استثناء ينتهي 31/12', button: 'عرض' });
      expect(await sees(TEMPORARY)).toEqual({ says: 'كلمة مرور مؤقتة', button: null });
      expect(await sees({})).toEqual({ says: '', button: null });
    });

    it('of several says only the first in the order', async () => {
      expect(await sees({ ...LOCKED, ...NO_ROLE, ...ENDING, ...TEMPORARY })).toEqual({ says: 'الحساب مقفل', button: 'فك القفل' });
      expect(await sees({ ...NO_ROLE, ...ENDING, ...TEMPORARY })).toEqual({ says: 'دخول بلا دور', button: 'إسناد دور' });
      expect(await sees({ ...ENDING, ...TEMPORARY })).toEqual({ says: 'استثناء ينتهي 31/12', button: 'عرض' });
    });

    it('asks nothing of who cannot sign in but the exception, nothing once the half hour is over', async () => {
      expect(await sees({ hasSystemAccess: false, ...LOCKED, ...NO_ROLE, ...TEMPORARY })).toEqual({ says: '', button: null });
      expect(await sees({ hasSystemAccess: false, ...ENDING })).toEqual({ says: 'استثناء ينتهي 31/12', button: 'عرض' });
      expect(await sees({ lockoutEnd: '2020-01-01T00:00:00Z' })).toEqual({ says: '', button: null });
    });

    it('a department manager, to whom no role is named, sees who signs in without one, and has no button for it', async () => {
      const manager = ['HR.Employees.View'];
      expect(await sees({ hasRole: false, roleNamesAr: null }, manager)).toEqual({ says: 'دخول بلا دور', button: null });
      expect(await sees({ hasRole: true, roleNamesAr: null }, manager)).toEqual({ says: '', button: null });
    });

    it('stays without its button for who may not act on it, or on this person', async () => {
      const but = (gone: string): string[] => MAY.filter((p) => p !== gone);
      expect(await sees(LOCKED, but('HR.Employees.Unlock'))).toEqual({ says: 'الحساب مقفل', button: null });
      expect(await sees(NO_ROLE, but('HR.Employees.AssignRoles'))).toEqual({ says: 'دخول بلا دور', button: null });
      expect(await sees(NO_ROLE, but('Identity.Roles.View'))).toEqual({ says: 'دخول بلا دور', button: null });
      expect(await sees({ ...LOCKED, mayManage: false })).toEqual({ says: 'الحساب مقفل', button: null });
      expect(await sees({ ...NO_ROLE, mayManage: false })).toEqual({ says: 'دخول بلا دور', button: null });
      expect(await sees({ ...NO_ROLE, id: 'me' })).toEqual({ says: 'دخول بلا دور', button: null });
      // Looking changes nothing.
      expect(await sees({ ...ENDING, mayManage: false })).toEqual({ says: 'استثناء ينتهي 31/12', button: 'عرض' });
    });

    it('a locked account reads «مقفل» under «الدخول»', async () => {
      const { el } = await open(MAY, { rows: [person(1, LOCKED)] });
      expect(cells(el, 1)[3]).toBe('مقفل');
    });

    it('«فك القفل» unlocks from the row, says whose account, and the row then says the next need', async () => {
      const { el, http, settle, press, lists } = await open(MAY, { rows: [person(1, { ...LOCKED, ...TEMPORARY })] });
      press('فك القفل').focus();
      TestBed.tick();
      press('فك القفل');
      TestBed.tick();
      // One call, however often it is pressed; and the row did not open.
      http.expectOne({ method: 'POST', url: '/api/employees/e1/unlock' }).flush(null);
      expect(TestBed.inject(Router).url).toBe('/employees');
      await settle([person(1, TEMPORARY)]);
      expect(lists).toHaveLength(2);
      expect(need(el)).toEqual({ says: 'كلمة مرور مؤقتة', button: null });
      expect(refusals(el)).toEqual([]);
      expect(TestBed.inject(ToastBus).messages().map((m) => m.text)).toEqual(['فُك قفل حساب موظف رقم 1.']);
      expect(document.activeElement).toBe(el.querySelector('tbody tr'));
    });

    it('a refusal is said once and whole under the rows, with whose it is, and the button stays', async () => {
      const locked = [person(1, LOCKED), person(2, LOCKED)];
      const { el, http, settle, press, lists, text } = await open(MAY, { rows: locked });
      press('فك القفل');
      TestBed.tick();
      const why = 'لا يمكن فك قفل هذا الحساب الآن: تجاوز عدد المحاولات المسموح به اليوم.';
      const refusal = { type: 'x', title: 'Employee.Refused', status: 409, detail: why };
      http.expectOne({ method: 'POST', url: '/api/employees/e1/unlock' }).flush(refusal, { status: 409, statusText: 'x' });
      await settle();
      expect(need(el)).toEqual({ says: 'الحساب مقفل', button: 'فك القفل' });
      expect(refusals(el)).toEqual([`موظف رقم 1: ${why}`]);
      expect(text().split(why)).toHaveLength(2);
      // No message that goes by itself says it too.
      expect(TestBed.inject(ToastBus).messages()).toEqual([]);
      expect(lists).toHaveLength(1);
      press('فك القفل: موظف رقم 1');
      await settle();
      expect(refusals(el)).toEqual([]);
    });

    it('two locked accounts are unlocked at once, each row busy, refused or done by itself', async () => {
      const { el, http, settle, press } = await open(MAY, { rows: [person(1, LOCKED), person(2, LOCKED)] });
      const busy = (row: number): boolean => el.querySelector(`tbody tr:nth-child(${row}) td:last-child button`)?.getAttribute('aria-busy') === 'true';
      const call = (id: string): TestRequest => http.expectOne({ method: 'POST', url: `/api/employees/${id}/unlock` });
      press('فك القفل: موظف رقم 1');
      TestBed.tick();
      expect([busy(1), busy(2)]).toEqual([true, false]);
      press('فك القفل: موظف رقم 2');
      TestBed.tick();
      expect([busy(1), busy(2)]).toEqual([true, true]);
      const second = call('e2');
      call('e1').flush({ type: 'x', title: 'Employee.Refused', status: 409, detail: 'رفض الخادم.' }, { status: 409, statusText: 'x' });
      await settle();
      expect([busy(1), busy(2)]).toEqual([false, true]);
      expect(refusals(el)).toEqual(['موظف رقم 1: رفض الخادم.']);
      second.flush(null);
      await settle([person(1, LOCKED), person(2)]);
      expect(need(el, 2)).toEqual({ says: '', button: null });
      // What was refused is still said.
      expect(refusals(el)).toEqual(['موظف رقم 1: رفض الخادم.']);
      expect(TestBed.inject(ToastBus).messages().map((m) => [m.text, m.kind])).toEqual([['فُك قفل حساب موظف رقم 2.', 'success']]);
    });

    it('«إسناد دور» opens the person at the step of the role, «عرض» at «الصلاحيات الخاصة», and the row itself at the file', async () => {
      const { el, settle, press } = await open(MAY, { rows: [person(1, NO_ROLE), person(2, ENDING)] });
      const opened = (): (string | null)[] => ['data-id', 'data-tab', 'data-step'].map((a) => el.querySelector('app-employee-record')!.getAttribute(a));
      press('إسناد دور');
      await settle();
      expect(opened()).toEqual(['e1', 'access', 'role']);
      press('عرض:');
      await settle();
      expect(opened()).toEqual(['e2', 'exceptions', null]);
      el.querySelector<HTMLElement>('tbody tr')!.click();
      await settle();
      expect(opened()).toEqual(['e1', null, null]);
    });

    it.each([
      ['unlock', 'access', null],
      ['role', 'access', 'role'],
      ['password', 'access', 'reset'],
      ['exceptions', 'exceptions', null],
      ['constructor', null, null],
    ])('a notification opens the person at `do=%s`, once: the address then keeps the person alone', async (at, tab, step) => {
      const { el, settle } = await open(MAY, { url: `/employees?open=e2&do=${at}`, rows: [person(1), person(2, NO_ROLE)] });
      await settle();
      expect(['data-id', 'data-tab', 'data-step'].map((a) => el.querySelector('app-employee-record')!.getAttribute(a))).toEqual(['e2', tab, step]);
      expect(TestBed.inject(Router).url).toBe(tab ? '/employees?open=e2' : `/employees?open=e2&do=${at}`);
    });

    it('on a phone the card has the need and its button, and nothing in their place without one', async () => {
      const wide = window.matchMedia;
      window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
      try {
        const { el } = await open(MAY, { rows: [person(1, LOCKED), person(2)] });
        const [first, second] = [...el.querySelectorAll('.ams-stack-actions')];
        expect(plain(first.querySelector('strong')?.textContent)).toBe('الحساب مقفل');
        expect(plain(first.querySelector('button')?.textContent)).toBe('فك القفل');
        expect(second.childElementCount).toBe(0);
      } finally {
        window.matchMedia = wide;
      }
    });
  });
});
