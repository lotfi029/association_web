import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, type TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, input, output } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { EmployeeCreateForm } from '../create/employee-create-form';
import type { DepartmentSummary, EmployeeListItem } from '../models/employee.model';
import { EmployeeRecord } from '../record/employee-record';
import { EmployeesListPage } from './employees-list';

@Component({ selector: 'app-employee-create-form', template: 'النموذج' })
class FormStub {
  readonly embedded = input(false);
  readonly compact = input(false);
  readonly created = output<void>();
  readonly cancelled = output<void>();
  readonly submitting = (): boolean => false;
}

@Component({ selector: 'app-employee-record', template: '', host: { '[attr.data-id]': 'employeeId()' } })
class RecordStub {
  readonly employeeId = input<string | null>(null);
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
  roleNamesAr: ['موظف'],
  ...over,
});
const dept = (id: string, nameAr: string, employeeCount: number | null): DepartmentSummary => ({ id, code: id, nameAr, managerId: null, managerName: null, isActive: true, employeeCount });

const HR = ['HR.Employees.View', 'HR.Employees.Create', 'HR.Employees.AssignRoles', 'Identity.Roles.View'];
const ROWS = [person(1, { roleNamesAr: ['موظف', 'الموارد البشرية'] }), person(2, { roleNamesAr: [], hasSystemAccess: false, employmentStatus: 'Suspended' })];
const DEPARTMENTS = [dept('d1', 'الموارد البشرية', 7), dept('d2', 'المالية', 0), dept('d3', 'خارج النطاق', null)];

async function open(held: readonly string[], { url = '/employees', rows = ROWS, departments = DEPARTMENTS } = {}) {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([{ path: 'employees', component: EmployeesListPage }]),
      { provide: PermissionService, useValue: { has: (p: string) => held.includes(p) } },
    ],
  });
  TestBed.overrideComponent(EmployeesListPage, { remove: { imports: [EmployeeCreateForm, EmployeeRecord] }, add: { imports: [FormStub, RecordStub] } });
  const harness = await RouterTestingHarness.create(url);
  const http = TestBed.inject(HttpTestingController);
  const el = harness.routeNativeElement!.parentElement!;
  /** Every list read sent so far, as its query; the counts (a page of one) are answered and left out. */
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
    expect(heads(el)).toEqual(['الموظف', 'القسم', 'الأدوار', 'الدخول', 'الحالة']);
    expect(cells(el, 1).slice(1)).toEqual(['الموارد البشرية', 'موظف، الموارد البشرية', 'لديه دخول', 'نشط']);
    expect(cells(el, 2).slice(1)).toEqual(['الموارد البشرية', '—', 'بلا دخول', 'موقوف']);
    expect(cells(el, 1)[0]).toContain('EMP_0001');
    expect(text()).toContain('12 موظفًا');
    expect(lists).toHaveLength(1);
  });

  it('has no roles column, no create button and no department of others for a department manager', async () => {
    const { el, text } = await open(['HR.Employees.View'], { rows: [person(1, { roleNamesAr: null })], departments: [dept('d1', 'الفريق', 1), dept('d2', 'قسم آخر', null)] });
    expect(heads(el)).toEqual(['الموظف', 'القسم', 'الدخول', 'الحالة']);
    expect(text()).not.toContain('موظف جديد');
    expect(listed(el)).toEqual(['كل الأقسام 12', 'الفريق 1']);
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
      expect(lists.at(-1)).toBe(`page=0&pageSize=20&${query}`);
      expect(figure(el, name).getAttribute('aria-pressed')).toBe('true');
      expect(el.querySelectorAll('ams-stat-card [aria-pressed="true"]')).toHaveLength(1);
    }
    press('موقوفون');
    await settle();
    expect(lists.at(-1)).toBe('page=0&pageSize=20');
    expect(el.querySelector('[data-testid="facet-chips"]')).toBeNull();
  });

  it('filters by a department and shows its people; an empty one shows 0', async () => {
    const { el, lists, settle, press } = await open(HR);
    expect(listed(el)).toEqual(['كل الأقسام 12', 'الموارد البشرية 7', 'المالية 0']);
    press('المالية');
    await settle();
    expect(lists.at(-1)).toBe('page=0&pageSize=20&departmentId=d2');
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
    expect(lists.at(-1)).toBe('page=0&pageSize=20&status=Inactive&hasSystemAccess=false');
    expect([...el.querySelectorAll('.ams-chip')].map((c) => c.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['الحالة:غير نشط', 'الدخول:بلا دخول']);
    press('إزالة غير نشط');
    await settle();
    expect(lists.at(-1)).toBe('page=0&pageSize=20&hasSystemAccess=false');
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
    expect(lists.at(-1)).toBe('page=0&pageSize=20&searchText=29010');
    expect(text()).toContain('لا شيء في هذه القائمة');
    press('عرض الكل');
    await settle();
    expect(lists.at(-1)).toBe('page=0&pageSize=20');
    expect(el.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(box.value).toBe('');
  });

  it('says that the list failed and reads it again', async () => {
    const { el, http, settle, press, text } = await open(HR);
    press('موقوفون');
    TestBed.tick();
    http.expectOne((q) => q.url === '/api/employees' && q.params.get('pageSize') === '20').flush(null, { status: 500, statusText: 'x' });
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

  it('opens «إضافة موظف» once with `?new=1` and leaves the address; nothing without the permission', async () => {
    const { el } = await open(HR, { url: '/employees?new=1' });
    expect(el.querySelector('[role="dialog"]')?.textContent).toContain('إضافة موظف');
    expect(el.querySelector('app-employee-create-form')).not.toBeNull();
    expect(TestBed.inject(Router).url).toBe('/employees');
    TestBed.resetTestingModule();
    const without = await open(['HR.Employees.View'], { url: '/employees?new=1' });
    expect(without.el.querySelector('[role="dialog"]')).toBeNull();
    expect(TestBed.inject(Router).url).toBe('/employees');
  });
});
