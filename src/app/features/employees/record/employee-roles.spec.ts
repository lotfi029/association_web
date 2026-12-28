import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { drawerParam } from '@core/router/drawer-param';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import type { EmployeeDetail, EmployeeRoleAssignment, RoleEffect } from '../models/employee.model';
import { EmployeeProfilePage } from '../profile/employee-profile-page';
import { EmployeeRecord } from './employee-record';

@Component({
  imports: [EmployeeRecord],
  template: `<app-employee-record [employeeId]="opened.id()" startTab="access" (closed)="opened.close()" (changed)="reads = reads + 1" />`,
})
class ListHost {
  readonly opened = drawerParam();
  reads = 0;
}

const person = (over: Partial<EmployeeDetail> = {}): EmployeeDetail => ({
  id: 'e1',
  employeeNumber: 'EMP_0004',
  firstNameAr: 'منى',
  lastNameAr: 'السيد',
  nationalId: '27205212310028',
  email: 'emp4@example.org',
  phoneNumber: null,
  departmentId: 'd1',
  departmentNameAr: 'الحسابات',
  hireDate: '2021-02-01',
  dateOfBirth: '1972-05-21',
  terminationDate: null,
  employmentStatus: 'Active',
  hasSystemAccess: true,
  mustChangePassword: false,
  notes: null,
  lockoutEnd: null,
  address: 'سنورس',
  mayManage: true,
  hasRole: true,
  roleNamesAr: ['موظف'],
  canHoldRoles: true,
  ...over,
});
const role = (id: string, name: string, nameAr: string, description: string, mayGive: boolean): EmployeeRoleAssignment => ({ id, name, nameAr, description, isSystemRole: true, mayGive });
const HR_ROLE = role('r-hr', 'HR', 'الموارد البشرية', 'ملفات الموظفين والأقسام', true);
const EMPLOYEE = role('r-emp', 'Employee', 'موظف', 'دور بلا صلاحيات', true);
const ACCOUNTANT = role('r-acc', 'Accountant', 'محاسب', 'يسجل الحركات', false);
const ADMIN_ROLE = role('r-admin', 'Admin', 'مدير النظام', 'كل الصلاحيات', false);
const ALL = [ADMIN_ROLE, HR_ROLE, ACCOUNTANT, EMPLOYEE];

const permission = (name: string, labelAr: string) => ({ permission: name, module: name.split('.')[0], labelAr });
const VIEW = permission('HR.Employees.View', 'عرض الموظفين');
const CREATE = permission('HR.Employees.Create', 'إضافة موظف');
const FUNDS = permission('Finance.Funds.View', 'عرض الصناديق');

const ASSIGN = 'HR.Employees.AssignRoles';
const HR = ['HR.Employees.View', ASSIGN, 'Identity.Roles.View'];

interface Api {
  held?: readonly EmployeeRoleAssignment[];
  all?: readonly EmployeeRoleAssignment[];
  /** What giving or removing each role changes; a string is the server's refusal. */
  effects?: Record<string, RoleEffect | string>;
  who?: EmployeeDetail;
}

const refuse = (detail: string) => [{ type: 'x', title: 'Role.Refused', status: 409, detail }, { status: 409, statusText: 'x' }] as const;

async function open(held: readonly string[], api: Api = {}, { me = 'me', url = '/employees?open=e1' } = {}) {
  const side = [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }];
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([
        { path: 'employees', component: ListHost, providers: side },
        { path: 'employees/:id', component: EmployeeProfilePage, providers: side },
        { path: 'roles/:id', children: [] },
      ]),
      { provide: PermissionService, useValue: { employeeId: signal(me), has: (p: string) => held.includes(p) } },
    ],
  });
  const harness = await RouterTestingHarness.create(url);
  const http = TestBed.inject(HttpTestingController);
  const root = harness.fixture.nativeElement as HTMLElement;
  const reads: string[] = [];
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
      for (const r of http.match((q) => q.method === 'GET')) {
        if (r.cancelled) continue;
        const path = r.request.url;
        reads.push(path);
        const effect = /^\/api\/employees\/e1\/roles\/([^/]+)\/effect$/.exec(path)?.[1];
        if (path === '/api/roles') r.flush(api.all ?? ALL);
        else if (path === '/api/employees/e1/roles') r.flush(api.held ?? []);
        else if (path === '/api/employees/e1') r.flush(api.who ?? person());
        else if (effect) {
          const answer = api.effects?.[effect] ?? { isHeld: false, permissions: [] };
          if (typeof answer === 'string') r.flush(...refuse(answer));
          else r.flush(answer);
        } else throw new Error(`unexpected read ${path}`);
      }
    }
    harness.detectChanges();
  };
  await settle();
  const clean = (e: Element | null | undefined): string => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const named = (b: Element): string => b.getAttribute('aria-label') ?? clean(b);
  const buttons = (): string[] => [...root.querySelectorAll('button')].map(named);
  const press = async (name: string): Promise<void> => {
    const found = [...root.querySelectorAll<HTMLElement>('button')].filter((b) => named(b) === name).at(-1);
    if (!found) throw new Error(`no button «${name}» among ${buttons().join(' | ')}`);
    found.click();
    await settle();
  };
  const select = (): HTMLSelectElement => root.querySelector<HTMLSelectElement>('select')!;
  const pick = async (label: string): Promise<void> => {
    select().value = [...select().options].find((o) => clean(o) === label)!.value;
    select().dispatchEvent(new Event('change'));
    await settle();
  };
  const answer = async (method: string, path: string, refusal?: string): Promise<void> => {
    const call = http.expectOne({ method, url: path });
    if (refusal) call.flush(...refuse(refusal));
    else call.flush(null);
    await settle();
  };
  return {
    harness,
    http,
    root,
    reads,
    press,
    buttons,
    select,
    pick,
    answer,
    choices: () => [...select().options].map(clean),
    text: () => clean(root),
    effect: () => clean(root.querySelector('[data-testid="emp-role-effect"]')),
    alert: () => clean(root.querySelector('[role="alert"]')),
    roles: () => [...root.querySelectorAll('.rec-roles li > div')].map((r) => [...r.children].map(clean).join(': ')),
    link: (name: string) => [...root.querySelectorAll('.rec-roles a')].find((a) => clean(a) === name)?.getAttribute('href') ?? null,
    lostUnder: () => [...root.querySelectorAll('[data-testid="emp-role-lost"] section')].map((s) => [clean(s.querySelector('h3')), [...s.querySelectorAll('li')].map(clean)]),
    lost: () => [...root.querySelectorAll('[data-testid="emp-role-lost"] li')].map(clean),
    window: () => root.querySelector('[data-testid="confirm-window"]'),
    listReads: () => (harness.routeDebugElement!.componentInstance as ListHost).reads,
  };
}

describe("an employee's roles", () => {
  beforeEach(() => {
    window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => TestBed.resetTestingModule());

  describe('giving one', () => {
    it('one step deeper: only the roles the user may give and the person lacks, and a line that the Admin gives the others', async () => {
      const o = await open(HR, { held: [EMPLOYEE] });
      await o.press('إسناد دور');
      expect(o.root.querySelectorAll('[role="dialog"]')).toHaveLength(1);
      expect(o.root.querySelector('[data-testid="drawer-head"]')?.textContent).toContain('إسناد دور');
      expect(o.choices()).toEqual(['اختر الدور', 'الموارد البشرية']);
      expect(o.text()).toContain('أدواره الآن: موظف');
      expect(o.text()).toContain('بقية الأدوار يسندها مدير النظام.');
      TestBed.resetTestingModule();
      const admin = await open(HR, { all: ALL.map((r) => ({ ...r, mayGive: true })) });
      await admin.press('إسناد دور');
      expect(admin.choices()).toEqual(['اختر الدور', 'مدير النظام', 'الموارد البشرية', 'محاسب', 'موظف']);
      expect(admin.text()).not.toContain('يسندها مدير النظام');
    });

    it('nothing left to give is said', async () => {
      const o = await open(HR, { held: [EMPLOYEE, HR_ROLE] });
      await o.press('إسناد دور');
      expect(o.text()).toContain('لا يوجد دور آخر يمكنك إسناده.');
    });

    it('says what the chosen role is and how many permissions it adds, or that it adds none', async () => {
      const o = await open(HR, { effects: { 'r-hr': { isHeld: false, permissions: [VIEW, CREATE] }, 'r-emp': { isHeld: false, permissions: [] } } });
      await o.press('إسناد دور');
      expect(o.effect()).toBe('');
      await o.pick('الموارد البشرية');
      expect(o.text()).toContain('ملفات الموظفين والأقسام');
      expect(o.effect()).toBe('يزيد عنده صلاحيتان.');
      await o.pick('موظف');
      expect(o.effect()).toBe('لا يزيد عنده شيء.');
    });

    it('gives it, comes back to the roles with it there, and the list is read again', async () => {
      const api: Api = { effects: { 'r-hr': { isHeld: false, permissions: [VIEW] } } };
      const o = await open(HR, api);
      await o.press('إسناد دور');
      await o.press('إسناد الدور');
      expect(o.alert()).toBe('اختر الدور.');
      await o.pick('الموارد البشرية');
      expect(o.alert()).toBe('');
      await o.press('إسناد الدور');
      api.held = [HR_ROLE];
      await o.answer('POST', '/api/employees/e1/roles/r-hr');
      expect(o.roles()).toEqual(['الموارد البشرية: ملفات الموظفين والأقسام']);
      expect(o.select()).toBeNull();
      expect(o.listReads()).toBe(1);
    });

    it('a refusal stays in the step with the choice', async () => {
      const o = await open(HR);
      await o.press('إسناد دور');
      await o.pick('الموارد البشرية');
      await o.press('إسناد الدور');
      await o.answer('POST', '/api/employees/e1/roles/r-hr', 'هذا الدور يسنده مدير النظام.');
      expect(o.alert()).toBe('هذا الدور يسنده مدير النظام.');
      expect(o.select().value).toBe('r-hr');
    });
  });

  describe('what shows', () => {
    const forRoles = (o: { buttons(): string[] }): string[] => o.buttons().filter((b) => b.includes('دور') && b !== 'الدخول والأدوار');

    it('each role with its description; a button to remove only the ones the user may give', async () => {
      const o = await open(HR, { held: [HR_ROLE, ACCOUNTANT] });
      expect(o.roles()).toEqual(['الموارد البشرية: ملفات الموظفين والأقسام', 'محاسب: يسجل الحركات']);
      expect(forRoles(o)).toEqual(['إزالة دور الموارد البشرية', 'إسناد دور']);
    });

    it("no button on one's own file or on a more-privileged person", async () => {
      expect(forRoles(await open(HR, { held: [HR_ROLE] }, { me: 'e1' }))).toEqual([]);
      TestBed.resetTestingModule();
      expect(forRoles(await open(HR, { held: [HR_ROLE], who: person({ mayManage: false }) }))).toEqual([]);
    });

    it('before sign-in was ever granted: no button, and the roles come after it', async () => {
      const o = await open(HR, { who: person({ hasSystemAccess: false, canHoldRoles: false }) });
      expect(forRoles(o)).toEqual([]);
      expect(o.text()).toContain('لا أدوار. تُسند بعد منح الدخول.');
      expect(o.text()).not.toContain('يتطلب صلاحية عرض الأدوار');
    });

    it('sign-in turned off again still takes roles; who signs in with none sees no page', async () => {
      const off = await open(HR, { who: person({ hasSystemAccess: false }) });
      expect(forRoles(off)).toEqual(['إسناد دور']);
      expect(off.text()).toContain('لا أدوار له الآن.');
      TestBed.resetTestingModule();
      expect((await open(HR)).text()).toContain('لا أدوار بعد، فلا يرى أي صفحة.');
    });

    it("a role's name opens the role, only for who may read roles", async () => {
      expect((await open(HR, { held: [ACCOUNTANT] })).link('محاسب')).toBe('/roles/r-acc');
      TestBed.resetTestingModule();
      const o = await open([ASSIGN], { held: [ACCOUNTANT] });
      expect(o.link('محاسب')).toBeNull();
      expect(o.roles()).toEqual(['محاسب: يسجل الحركات']);
      expect(o.reads).not.toContain('/api/roles');
    });
  });

  describe('removing one', () => {
    it('asks first and names what the person loses, at the side; «رجوع» keeps the role', async () => {
      const o = await open(HR, { held: [HR_ROLE], effects: { 'r-hr': { isHeld: true, permissions: [VIEW, FUNDS, CREATE] } } });
      expect(o.window()).toBeNull();
      await o.press('إزالة دور الموارد البشرية');
      expect(o.window()?.textContent).toContain('إزالة دور «الموارد البشرية»');
      expect(o.window()?.textContent).toContain('يفقد منى السيد 3 صلاحيات:');
      expect(o.lost()).toEqual(['عرض الموظفين', 'إضافة موظف', 'عرض الصناديق']);
      await o.press('رجوع');
      expect(o.window()).toBeNull();
      o.http.expectNone({ method: 'DELETE' });
    });

    it('names the module of each permission as the rest of the pages do: the families are not «المخزون»', async () => {
      const permissions = [permission('Inventory.Beneficiaries.View', 'عرض الأسر'), permission('Inventory.Items.View', 'عرض الأصناف'), permission('Identity.Roles.View', 'عرض الأدوار'), permission('Inventory.Beneficiaries.Create', 'إضافة أسرة')];
      const o = await open(HR, { held: [HR_ROLE], effects: { 'r-hr': { isHeld: true, permissions } } });
      await o.press('إزالة دور الموارد البشرية');
      expect(o.lostUnder()).toEqual([
        ['الأسر والكفالات', ['عرض الأسر', 'إضافة أسرة']],
        ['المخزون', ['عرض الأصناف']],
        ['الأدوار والإعدادات', ['عرض الأدوار']],
      ]);
    });

    it('says that nothing is lost when the role takes nothing away', async () => {
      const o = await open(HR, { held: [EMPLOYEE], effects: { 'r-emp': { isHeld: true, permissions: [] } } });
      await o.press('إزالة دور موظف');
      expect(o.window()?.textContent).toContain('لا يفقد منى السيد شيئًا.');
      expect(o.lost()).toEqual([]);
    });

    it('removes it, and the roles and the list are read again; the same on the page', async () => {
      for (const url of ['/employees?open=e1', '/employees/e1?tab=access']) {
        const api: Api = { held: [HR_ROLE], effects: { 'r-hr': { isHeld: true, permissions: [VIEW] } } };
        const o = await open(HR, api, { url });
        await o.press('إزالة دور الموارد البشرية');
        expect(o.window()?.textContent).toContain('يفقد منى السيد صلاحية واحدة:');
        await o.press('إزالة الدور');
        api.held = [];
        await o.answer('DELETE', '/api/employees/e1/roles/r-hr');
        expect(o.window()).toBeNull();
        expect(o.roles()).toEqual([]);
        if (url.includes('?open')) expect(o.listReads()).toBe(1);
        TestBed.resetTestingModule();
      }
    });

    it("the server's refusal shows in the question, which stays open", async () => {
      const o = await open(HR, { held: [HR_ROLE], effects: { 'r-hr': { isHeld: true, permissions: [VIEW] } } });
      await o.press('إزالة دور الموارد البشرية');
      await o.press('إزالة الدور');
      await o.answer('DELETE', '/api/employees/e1/roles/r-hr', 'لا يبقى بعدها موظف يملك إسناد الصلاحيات.');
      expect(o.window()?.querySelector('[role="alert"]')?.textContent).toContain('لا يبقى بعدها موظف يملك إسناد الصلاحيات.');
      expect(o.roles()).toHaveLength(1);
    });

    it('without what is lost there is no question: the reason shows by the roles', async () => {
      const o = await open(HR, { held: [HR_ROLE], effects: { 'r-hr': 'الدور غير موجود.' } });
      await o.press('إزالة دور الموارد البشرية');
      expect(o.window()).toBeNull();
      expect(o.alert()).toBe('الدور غير موجود.');
    });
  });
});
