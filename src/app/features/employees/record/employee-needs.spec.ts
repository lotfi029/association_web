import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, input, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { drawerParam } from '@core/router/drawer-param';
import { ExceptionWrites } from '@data/hr/exception-writes';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import type { EmployeeDetail, EmployeeRoleAssignment } from '../models/employee.model';
import { EmployeeProfilePage } from '../profile/employee-profile-page';
import { EmployeeRecord } from './employee-record';

@Component({ selector: 'app-exceptions-stub', template: 'الاستثناءات' })
class ExceptionsStub {
  readonly employee = input<string | null>(null);
  readonly personName = input('');
  readonly readOnly = input(false);
  readonly signsIn = input(true);
  readonly showAll = input<(() => void) | null>(null);
  readonly asOf = input(0);
}

/** The list, as far as the window is concerned; `step` is what the row's button asked for. */
@Component({
  imports: [EmployeeRecord],
  template: `<app-employee-record [employeeId]="opened.id()" [startTab]="step() ? 'access' : null" [startStep]="step()" (closed)="opened.close()" (changed)="reads = reads + 1" />`,
})
class ListHost {
  readonly opened = drawerParam();
  readonly step = signal<'role' | 'reset' | null>(wanted);
  reads = 0;
}
let wanted: 'role' | 'reset' | null = null;

const person = (over: Partial<EmployeeDetail> = {}): EmployeeDetail => ({
  id: 'e1',
  employeeNumber: 'EMP_0005',
  firstNameAr: 'أحمد',
  lastNameAr: 'جابر',
  nationalId: '27205212310028',
  email: 'emp5@example.org',
  phoneNumber: null,
  departmentId: 'd1',
  departmentNameAr: 'المخزن',
  hireDate: '2021-04-11',
  dateOfBirth: '1972-05-21',
  terminationDate: null,
  employmentStatus: 'Active',
  hasSystemAccess: true,
  hasRole: true,
  roleNamesAr: ['أمين المخزن'],
  mustChangePassword: false,
  notes: null,
  lockoutEnd: null,
  address: null,
  mayManage: true,
  canHoldRoles: true,
  ...over,
});
const KEEPER: EmployeeRoleAssignment = { id: 'r1', name: 'Storekeeper', nameAr: 'أمين المخزن', description: null, isSystemRole: true, mayGive: true };
const EMPLOYEE: EmployeeRoleAssignment = { id: 'r2', name: 'Employee', nameAr: 'موظف', description: null, isSystemRole: true, mayGive: true };
/** The nearest end first, as the API sends them; the first is already 31/12 in Cairo. */
const soon = (employeeId: string) => [
  { employeeId, permission: 'Finance.Funds.View', isGranted: true, expiresAt: '2026-12-30T22:30:00Z', employeeNameAr: 'أحمد جابر', reason: 'جرد' },
  { employeeId, permission: 'Finance.Loans.View', isGranted: true, expiresAt: '2027-01-01T21:59:59Z', employeeNameAr: 'أحمد جابر', reason: 'جرد' },
];
const CATALOG = [{ permission: 'Finance.Funds.View', module: 'Finance', entity: 'Funds', action: 'View', labelAr: 'عرض الصناديق', isDangerous: false, impliedBy: null }];

const LOCKED = { lockoutEnd: '2999-01-01T00:00:00Z' };
const TEMPORARY = { mustChangePassword: true };
const HR = ['HR.Employees.View', 'HR.Employees.Unlock', 'HR.Employees.AssignRoles', 'Identity.Roles.View'];
const ADMIN = [...HR, 'HR.Employees.AssignPermissions'];

interface Setup {
  readonly held?: readonly string[];
  readonly me?: string;
  readonly url?: string;
  readonly over?: Partial<EmployeeDetail>;
  readonly roles?: readonly EmployeeRoleAssignment[];
  readonly ending?: readonly object[];
  readonly catalog?: readonly object[] | null;
  readonly step?: 'role' | 'reset' | null;
  readonly fails?: { readonly endingFails?: boolean };
}

async function open({ held = ADMIN, me = 'me', url = '/employees?open=e1', over = {}, roles = [KEEPER], ending = [], catalog = CATALOG, step = null, fails = {} }: Setup = {}) {
  const server = { person: person(over), roles, ending, endingFails: false, ...fails };
  /** As the API does: the names of the roles, for who may read a person's roles or the roles themselves. */
  const names = (): string[] | null => (held.includes('HR.Employees.AssignRoles') || held.includes('Identity.Roles.View') ? server.roles.map((r) => r.nameAr!) : null);
  wanted = step;
  const route = { data: { overrides: () => Promise.resolve(ExceptionsStub) }, providers: [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }] };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([
        { path: 'employees', component: ListHost, ...route },
        { path: 'employees/:id', component: EmployeeProfilePage, ...route },
      ]),
      { provide: PermissionService, useValue: { employeeId: signal(me), has: (p: string) => held.includes(p) } },
    ],
  });
  const harness = await RouterTestingHarness.create(url);
  const http = TestBed.inject(HttpTestingController);
  const root = harness.fixture.nativeElement as HTMLElement;
  const reads: string[] = [];
  const settle = async (): Promise<void> => {
    // The person, then their exceptions, then the name of the permission: each read waits for the one before.
    for (let i = 0; i < 8; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
      for (const r of http.match((q) => q.method === 'GET')) {
        if (r.cancelled) continue;
        reads.push(r.request.url);
        const known: Record<string, unknown> = {
          '/api/employees/e1': { ...server.person, hasRole: server.roles.length > 0, roleNamesAr: names() },
          '/api/employees/e1/roles': server.roles,
          '/api/roles': [KEEPER, EMPLOYEE],
          '/api/permissions/expiring': server.endingFails ? null : server.ending,
          '/api/permissions/catalog': catalog,
        };
        const body = known[r.request.url];
        if (body) r.flush(body);
        else r.flush(null, { status: 500, statusText: 'x' });
      }
    }
    harness.detectChanges();
  };
  await settle();
  const clean = (e: Element | null | undefined): string => (e?.textContent ?? '').replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  const box = (): HTMLElement | null => root.querySelector('[data-testid="employee-needs"]');
  const press = async (name: string, within: HTMLElement = root): Promise<void> => {
    const found = [...within.querySelectorAll<HTMLElement>('button')].find((b) => clean(b) === name)!;
    found.focus();
    found.click();
    await settle();
  };
  return {
    server, http, root, settle, clean, press, reads, box,
    /** Each need at the top: its sentence, then its button. */
    needs: () => [...(box()?.querySelectorAll('[data-attention-id]') ?? [])].map((li) => [clean(li.querySelector('b')), clean(li.querySelector('button'))].filter(Boolean)),
    title: () => clean([...root.querySelectorAll('[role="dialog"] h2')].at(-1)),
    tab: () => clean(root.querySelector('[role="tab"][aria-selected="true"]')),
    answer: async (refusal?: string): Promise<void> => {
      const call = http.expectOne({ method: 'POST', url: '/api/employees/e1/unlock' });
      if (refusal) call.flush({ type: 'x', title: 'Employee.Refused', status: 409, detail: refusal }, { status: 409, statusText: 'x' });
      else {
        server.person = { ...server.person, lockoutEnd: null };
        call.flush(null);
      }
      await settle();
    },
    listReads: () => (harness.routeDebugElement!.componentInstance as ListHost).reads,
  };
}

const LOCK = ['الحساب مقفل بعد محاولات دخول خاطئة', 'فك القفل'];
const ROLE = ['له دخول بلا دور، فلا يرى أي صفحة', 'إسناد دور'];
const ENDS = ['استثناء «عرض الصناديق» ينتهي 31/12/2026', 'عرض'];
const PASSWORD = ['لم يغيّر كلمة المرور المؤقتة بعد'];
const ALL: Setup = { over: { ...LOCKED, ...TEMPORARY }, roles: [], ending: soon('e1') };

describe('what the person needs now, at the top of their window and page', () => {
  beforeEach(() => {
    window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => TestBed.resetTestingModule());

  const sees = async (setup: Setup): Promise<string[][]> => {
    const { needs } = await open(setup);
    TestBed.resetTestingModule();
    return needs();
  };

  it('says each need alone, and nothing when there is none', async () => {
    expect(await sees({ over: LOCKED })).toEqual([LOCK]);
    expect(await sees({ roles: [] })).toEqual([ROLE]);
    expect(await sees({ ending: soon('e1') })).toEqual([ENDS]);
    expect(await sees({ over: TEMPORARY })).toEqual([PASSWORD]);
    expect(await sees({ ending: soon('e2') })).toEqual([]);
  });

  it('says them all together, the most urgent first, above the tabs of the window and of the page', async () => {
    for (const url of ['/employees?open=e1', '/employees/e1']) {
      const { needs, box, root } = await open({ ...ALL, url });
      expect(needs()).toEqual([LOCK, ROLE, ENDS, PASSWORD]);
      const firstTab = root.querySelector('[role="tab"]')!;
      expect(box()!.compareDocumentPosition(firstTab) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      TestBed.resetTestingModule();
    }
  });

  it('stay without their buttons for who may not act, and the exception is not asked for by who may not manage any', async () => {
    const above = await open({ ...ALL, over: { ...ALL.over, mayManage: false } });
    expect(above.needs()).toEqual([[LOCK[0]], [ROLE[0]], ENDS, PASSWORD]);
    TestBed.resetTestingModule();
    const manager = await open({ ...ALL, held: ['HR.Employees.View'] });
    expect(manager.needs()).toEqual([[LOCK[0]], [ROLE[0]], PASSWORD]);
    expect(manager.reads).toEqual(['/api/employees/e1']);
    TestBed.resetTestingModule();
    expect(await sees({ held: ['HR.Employees.View'], url: '/employees/e1', roles: [] })).toEqual([[ROLE[0]]]);
    expect(await sees({ held: ['HR.Employees.View'] })).toEqual([]);
    expect(await sees({ roles: [], me: 'e1' })).toEqual([[ROLE[0]]]);
  });

  it('who reads the roles but not who holds them is told too of a sign-in without a role', async () => {
    const auditor = ['HR.Employees.View', 'Identity.Roles.View'];
    const { needs, reads } = await open({ held: auditor, roles: [] });
    expect(needs()).toEqual([[ROLE[0]]]);
    expect(reads).not.toContain('/api/employees/e1/roles');
    TestBed.resetTestingModule();
    expect(await sees({ held: auditor })).toEqual([]);
  });

  it('the ending exception stays in its place when the person is read again', async () => {
    const o = await open({ over: LOCKED, ending: soon('e1') });
    await o.press('فك القفل', o.box()!);
    await o.answer();
    expect(o.reads.filter((url) => url === '/api/employees/e1')).toHaveLength(2);
    expect(o.needs()).toEqual([ENDS]);
    expect(o.reads.filter((url) => url === '/api/permissions/expiring')).toHaveLength(1);
    // Nor does it lose its name while the exceptions themselves are read again.
    TestBed.inject(ExceptionWrites).made();
    await o.settle();
    expect(o.needs()).toEqual([ENDS]);
    expect(o.reads.filter((url) => url === '/api/permissions/catalog')).toHaveLength(1);
  });

  it('exceptions that could not be read are said where the need would stand, and are read again on a press', async () => {
    for (const url of ['/employees?open=e1', '/employees/e1']) {
      const o = await open({ url, ending: soon('e1'), fails: { endingFails: true } });
      const failed = (): HTMLElement | null => o.root.querySelector('[data-testid="ending-failed"]');
      expect(o.clean(failed())).toContain('تعذّر تحميل الاستثناءات التي تنتهي قريبًا.');
      expect(failed()!.compareDocumentPosition(o.root.querySelector('[role="tab"]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      o.server.endingFails = false;
      await o.press('إعادة المحاولة');
      expect(failed()).toBeNull();
      expect(o.needs()).toEqual([ENDS]);
      TestBed.resetTestingModule();
    }
  });

  it('an exception whose permission has no name yet is told by its last day alone', async () => {
    expect(await sees({ ending: soon('e1'), catalog: null })).toEqual([['استثناء ينتهي 31/12/2026', 'عرض']]);
  });

  it('«فك القفل» from «الملف» unlocks, and the need goes', async () => {
    const o = await open({ over: LOCKED });
    await o.press('فك القفل', o.box()!);
    await o.answer();
    expect(o.needs()).toEqual([]);
    expect(o.listReads()).toBe(1);
    expect(document.activeElement?.getAttribute('role')).toBe('tab');
  });

  it('on the page too the open tab takes the focus when the pressed button goes', async () => {
    const locked = await open({ url: '/employees/e1', over: LOCKED });
    await locked.press('فك القفل', locked.box()!);
    await locked.answer();
    expect(locked.needs()).toEqual([]);
    expect(locked.clean(document.activeElement)).toBe('الملف');
    TestBed.resetTestingModule();
    const ending = await open({ url: '/employees/e1', ending: soon('e1') });
    await ending.press('عرض', ending.box()!);
    expect(ending.clean(document.activeElement)).toBe('الصلاحيات الخاصة');
  });

  it('a refusal shows once, on the need it was pressed on', async () => {
    const o = await open({ over: LOCKED });
    await o.press('الدخول والأدوار');
    await o.press('فك القفل', o.box()!);
    await o.answer('رفض الخادم.');
    expect([...o.root.querySelectorAll('[role="alert"]')].map(o.clean)).toEqual(['رفض الخادم.']);
    expect(o.box()!.querySelector('[role="alert"]')).not.toBeNull();
    expect(o.needs()).toEqual([LOCK]);
  });

  it('«إسناد دور» opens the step over the needs; «رجوع» comes back to them, and a saved role to «الدخول والأدوار»', async () => {
    const o = await open({ roles: [] });
    await o.press('إسناد دور', o.box()!);
    expect(o.title()).toBe('إسناد دور');
    expect(o.box()).toBeNull();
    await o.press('رجوع');
    expect(o.tab()).toBe('الملف');
    expect(o.needs()).toEqual([ROLE]);
    await o.press('إسناد دور', o.box()!);
    const select = o.root.querySelector('select')!;
    select.value = 'r2';
    select.dispatchEvent(new Event('change'));
    await o.settle();
    await o.press('إسناد الدور');
    o.server.roles = [EMPLOYEE];
    o.http.expectOne({ method: 'POST', url: '/api/employees/e1/roles/r2' }).flush(null);
    await o.settle();
    expect(o.needs()).toEqual([]);
    expect(o.tab()).toBe('الدخول والأدوار');
  });

  it('«عرض» opens «الصلاحيات الخاصة», where the need is not said again; it goes once the exception is cancelled', async () => {
    const o = await open({ ending: soon('e1') });
    await o.press('عرض', o.box()!);
    expect(o.tab()).toBe('الصلاحيات الخاصة');
    expect(o.needs()).toEqual([]);
    expect(document.activeElement?.getAttribute('role')).toBe('tab');
    o.server.ending = [];
    TestBed.inject(ExceptionWrites).made();
    await o.settle();
    await o.press('الملف');
    expect(o.needs()).toEqual([]);
  });

  describe('opened by «إسناد دور» of the row', () => {
    it('starts at the step of the role, and «رجوع» leads to «الدخول والأدوار»', async () => {
      const o = await open({ roles: [], step: 'role' });
      expect(o.title()).toBe('إسناد دور');
      await o.press('رجوع');
      expect(o.title()).toBe('أحمد جابر');
      expect(o.tab()).toBe('الدخول والأدوار');
    });

    it('stays at «الدخول والأدوار» for who may give none', async () => {
      const o = await open({ roles: [], step: 'role', over: { mayManage: false } });
      expect(o.title()).toBe('أحمد جابر');
      expect(o.tab()).toBe('الدخول والأدوار');
    });
  });

  describe('opened at the reset of the password, by a notification', () => {
    const RESET = [...HR, 'HR.Employees.ResetPassword'];
    it('starts at that step and resets nothing by itself; «رجوع» leads to «الدخول والأدوار»', async () => {
      const o = await open({ held: RESET, step: 'reset' });
      expect(o.title()).toBe('إعادة تعيين كلمة المرور');
      o.http.expectNone((r) => r.method !== 'GET');
      await o.press('رجوع');
      expect(o.tab()).toBe('الدخول والأدوار');
    });

    it.each([
      ['may not reset it', { held: HR }],
      ['may not manage this person', { held: RESET, over: { mayManage: false } }],
      ['meets a person whose sign-in was taken away', { held: RESET, over: { hasSystemAccess: false } }],
    ] satisfies [string, Setup][])('stays at «الدخول والأدوار» for who %s', async (_, setup) => {
      const o = await open({ ...setup, step: 'reset' });
      expect(o.title()).toBe('أحمد جابر');
      expect(o.tab()).toBe('الدخول والأدوار');
    });
  });
});
