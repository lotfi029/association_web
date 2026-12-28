import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IdleService } from '@core/auth/idle.service';
import { TokenStore } from '@core/auth/token-store';
import { PermissionService } from '@core/permissions/permission.service';
import { drawerParam } from '@core/router/drawer-param';
import { leaveGuard } from '@core/router/leave-guard';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import type { EmployeeDetail, EmployeeRoleAssignment } from '../models/employee.model';
import { EmployeeProfilePage } from '../profile/employee-profile-page';
import { EmployeeRecord } from './employee-record';

@Component({
  imports: [EmployeeRecord],
  template: `<app-employee-record [employeeId]="opened.id()" (closed)="opened.close()" (changed)="reads = reads + 1" />`,
})
class ListHost {
  readonly opened = drawerParam();
  reads = 0;
}

@Component({ template: 'صفحة الدخول' })
class SignInStub {}
@Component({ template: 'الرئيسية' })
class HomeStub {}

const person = (over: Partial<EmployeeDetail> = {}): EmployeeDetail => ({
  id: 'e1',
  employeeNumber: 'EMP_0018',
  firstNameAr: 'مروة',
  lastNameAr: 'حسن',
  nationalId: '29005212310028',
  email: 'marwa@example.org',
  phoneNumber: '01000001018',
  departmentId: 'd1',
  departmentNameAr: 'الحسابات',
  hireDate: '2021-02-01',
  dateOfBirth: '1990-05-21',
  terminationDate: null,
  employmentStatus: 'Active',
  hasSystemAccess: false,
  mustChangePassword: false,
  notes: 'ملاحظة',
  lockoutEnd: null,
  address: 'سنورس',
  mayManage: true,
  hasRole: true,
  roleNamesAr: ['موظف'],
  canHoldRoles: false,
  ...over,
});
const role = (id: string, nameAr: string, mayGive = true): EmployeeRoleAssignment => ({ id, name: `Code${id}`, nameAr, description: `وصف ${nameAr}`, isSystemRole: true, mayGive });
const RULES = { minLength: 8, requireUppercase: true, requireLowercase: true, requireDigit: true, requireSymbol: false, historyCount: 5 };
const RULE = '8 أحرف على الأقل، منها حرف كبير وحرف صغير ورقم.';

const P = { view: 'HR.Employees.View', update: 'HR.Employees.Update', grant: 'HR.Employees.GrantAccess', assign: 'HR.Employees.AssignRoles', roles: 'Identity.Roles.View' };
const ALL = Object.values(P);
const without = (...gone: string[]): string[] => ALL.filter((p) => !gone.includes(p));

interface Call {
  readonly method: string;
  readonly url: string;
}
const GRANT: Call = { method: 'POST', url: '/api/employees/e1/access/grant' };
const GENERATED: Call = { method: 'POST', url: '/api/employees/e1/access/grant-with-generated-password' };
const MAIL: Call = { method: 'PUT', url: '/api/employees/e1' };
const GIVE: Call = { method: 'POST', url: '/api/employees/e1/roles/r2' };
const RESET: Call = { method: 'POST', url: '/api/employees/e1/password-reset' };
const RESET_GENERATED: Call = { method: 'POST', url: '/api/employees/e1/password-reset-with-generated-password' };
const UNLOCK: Call = { method: 'POST', url: '/api/employees/e1/unlock' };
const REVOKE: Call = { method: 'POST', url: '/api/employees/e1/access/revoke' };

interface Setup {
  readonly held?: readonly string[];
  /** The reader's own number. */
  readonly me?: string;
  readonly url?: string;
  readonly over?: Partial<EmployeeDetail>;
  /** The roles held from before: whoever has some was given sign-in once. */
  readonly earlier?: readonly EmployeeRoleAssignment[];
  /** Every role of the system. */
  readonly all?: readonly EmployeeRoleAssignment[];
  readonly rolesFail?: boolean;
  /** The read of the person's own roles: refused, or not answered until `late` says so. */
  readonly heldRead?: 'fails' | 'waits';
  readonly rulesFail?: boolean;
}

const BOTH = [role('r1', 'محاسب'), role('r2', 'باحث اجتماعي')];

/** The person's window (or page) at «الدخول والأدوار», over an API that keeps what is saved in it. */
async function open({ held = ALL, me = 'me', url = '/employees?open=e1', over = {}, earlier = [], all = BOTH, rolesFail = false, heldRead, rulesFail = false }: Setup = {}) {
  const server = { person: person({ canHoldRoles: earlier.length > 0, ...over }), roles: [...earlier] };
  const reads: string[] = [];
  const waiting: TestRequest[] = [];
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([
        { path: 'employees', component: ListHost, providers: [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }] },
        { path: 'login', component: SignInStub },
        { path: 'home', component: HomeStub },
        { path: 'employees/:id', component: EmployeeProfilePage, canDeactivate: [leaveGuard], providers: [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }] },
      ]),
      { provide: PermissionService, useValue: { employeeId: signal(me), has: (p: string) => held.includes(p) } },
    ],
  });
  const harness = await RouterTestingHarness.create(url);
  const http = TestBed.inject(HttpTestingController);
  const root = harness.fixture.nativeElement as HTMLElement;
  const failed = { status: 500, statusText: 'x' };
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
      for (const r of http.match((q) => q.method === 'GET')) {
        if (r.cancelled) continue;
        const asked = r.request.url;
        reads.push(asked);
        if (asked === '/api/employees/e1') r.flush(server.person);
        else if (asked === '/api/employees/e2') r.flush(person({ id: 'e2', firstNameAr: 'هند' }));
        else if (asked === '/api/employees/e1/roles') {
          if (heldRead === 'waits') waiting.push(r);
          else if (heldRead === 'fails') r.flush(null, failed);
          else r.flush([...server.roles]);
        }
        else if (asked === '/api/employees/e1/roles/r2/effect') r.flush({ isHeld: false, permissions: [] });
        else if (asked === '/api/auth/password-rules') r.flush(rulesFail ? null : RULES, rulesFail ? failed : undefined);
        else if (asked === '/api/roles') r.flush(rolesFail ? null : [...all], rolesFail ? failed : undefined);
        else r.flush([]);
      }
    }
    harness.detectChanges();
  };
  const nameOf = (b: Element): string => (b.getAttribute('aria-label') ?? b.textContent ?? '').replace(/\s+/g, ' ').trim();
  // The file stays, hidden, under a step.
  const shown = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('button')].filter((b) => !b.closest('[hidden]'));
  const buttons = (): string[] => shown().map(nameOf);
  const press = async (name: string): Promise<void> => {
    const found = shown().filter((b) => nameOf(b) === name).at(-1);
    if (!found) throw new Error(`no button «${name}» among ${buttons().join(' | ')}`);
    found.focus();
    found.click();
    await settle();
  };
  const field = (label: string): HTMLInputElement | HTMLSelectElement | null => {
    const found = [...root.querySelectorAll('label')].find((l) => l.textContent?.trim() === label);
    return found ? root.querySelector(`[id="${found.htmlFor}"]`) : null;
  };
  const type = async (label: string, value: string): Promise<void> => {
    const f = field(label)!;
    f.value = value;
    f.dispatchEvent(new Event('input', { bubbles: true }));
    f.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
  };
  const choose = async (label: string): Promise<void> => {
    [...root.querySelectorAll<HTMLElement>('.ams-choice')].find((c) => c.querySelector('strong')?.textContent === label)!.click();
    await settle();
  };
  const silent = (): void => http.expectNone((q) => q.method !== 'GET');
  /** Answers the one call that is out now: `refusal` is the server's sentence, or 0 for a connection that dropped. */
  const answer = async (call: Call, reply: object | null = null, refusal?: string | 0): Promise<unknown> => {
    const sent = http.expectOne((q) => q.method !== 'GET');
    expect({ method: sent.request.method, url: sent.request.url }).toEqual(call);
    if (refusal === 0) sent.error(new ProgressEvent('error'));
    else if (refusal) sent.flush({ type: 'x', title: 'Employee.Refused', status: 409, detail: refusal }, { status: 409, statusText: 'x' });
    else {
      if (call === MAIL) server.person = { ...server.person, email: (sent.request.body as { email: string }).email };
      else if (call === GIVE) server.roles.push(role('r2', 'باحث اجتماعي'));
      else if (call === UNLOCK) server.person = { ...server.person, lockoutEnd: null };
      else if (call === REVOKE) server.person = { ...server.person, hasSystemAccess: false };
      else server.person = { ...server.person, hasSystemAccess: true, mustChangePassword: true, canHoldRoles: true };
      sent.flush(reply);
    }
    await settle();
    return sent.request.body;
  };
  await settle();
  await press('الدخول والأدوار');
  return {
    late: async () => {
      waiting.splice(0).forEach((r) => r.flush([...server.roles]));
      await settle();
    },
    root, settle, press, buttons, field, type, choose, answer, silent, reads,
    text: () => (root.textContent ?? '').replace(/\s+/g, ' '),
    title: () => [...root.querySelectorAll('[role="dialog"] h2')].at(-1)?.textContent?.trim(),
    alert: () => root.querySelector('[role="alert"]')?.textContent?.trim() ?? '',
    options: () => [...(field('الدور') as HTMLSelectElement).options].map((o) => o.textContent!.trim()),
    listReads: () => (harness.routeDebugElement!.componentInstance as ListHost).reads,
  };
}

describe('«منح الدخول»', () => {
  beforeEach(() => {
    window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('with an e-mail in the file: the system chooses the password, shown once with «نسخ» and gone after «تم»', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const logged = [vi.spyOn(console, 'log'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')];
    const o = await open();
    await o.press('منح الدخول');
    expect(o.root.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    expect(o.title()).toBe('منح الدخول');
    expect(o.text()).toContain('يدخل بالبريد marwa@example.org');
    expect(o.field('البريد الإلكتروني')).toBeNull();
    expect(o.field('كلمة المرور')).toBeNull();
    await o.press('منح الدخول');
    await o.answer(GENERATED, { password: 'Kp-1234-xyz' });
    o.silent();
    expect(o.title()).toBe('فُتح الدخول');
    for (const said of ['تظهر الآن فقط', 'Kp-1234-xyz', 'ويغيّر كلمة المرور عند أول دخول']) expect(o.text()).toContain(said);
    expect(document.activeElement?.textContent).toContain('Kp-1234-xyz');
    expect(o.listReads()).toBe(1);
    await o.press('نسخ');
    expect(writeText).toHaveBeenCalledWith('Kp-1234-xyz');
    await o.press('تم');
    expect(o.text()).not.toContain('Kp-1234-xyz');
    expect(o.text()).toContain('مفعّل');
    expect(o.buttons()).not.toContain('منح الدخول');
    const kept = JSON.stringify([logged.map((l) => l.mock.calls), { ...localStorage }, { ...sessionStorage }, TestBed.inject(Router).url]);
    expect(kept).not.toContain('Kp-1234-xyz');
  });

  it('a typed password: a weak one is refused with the rule before anything is sent, and it is never shown', async () => {
    const o = await open();
    await o.press('منح الدخول');
    await o.choose('أكتبها أنا');
    expect(o.text()).toContain(RULE);
    expect(o.text()).not.toContain('لا يمكن تكرار');
    await o.press('منح الدخول');
    expect(o.alert()).toBe('اكتب كلمة المرور.');
    for (const weak of ['Ab1', 'abcd1234', 'ABCD1234', 'Abcdefgh']) {
      await o.type('كلمة المرور', weak);
      expect(o.alert()).toBe('');
      await o.press('منح الدخول');
      expect(o.alert()).toBe(`كلمة المرور ${RULE}`);
      o.silent();
    }
    await o.type('كلمة المرور', 'Abcd1234');
    await o.press('منح الدخول');
    expect(await o.answer(GRANT)).toEqual({ initialPassword: 'Abcd1234' });
    expect(o.title()).toBe('فُتح الدخول');
    expect(o.text()).toContain('حُفظت كلمة المرور التي كتبتها.');
    expect(o.text()).not.toContain('Abcd1234');
    expect(o.buttons()).not.toContain('نسخ');
  });

  it('when the rules cannot be read, the server judges a typed password, and its sentence shows', async () => {
    const o = await open({ rulesFail: true });
    await o.press('منح الدخول');
    await o.choose('أكتبها أنا');
    await o.type('كلمة المرور', 'abc');
    await o.press('منح الدخول');
    await o.answer(GRANT, null, 'كلمة المرور قصيرة.');
    expect(o.alert()).toBe('كلمة المرور قصيرة.');
    expect((o.field('كلمة المرور') as HTMLInputElement).value).toBe('abc');
    expect(o.title()).toBe('منح الدخول');
  });

  it('without an e-mail in the file: it is asked for, saved in the file with the other facts as they are, then sign-in is given', async () => {
    const o = await open({ over: { email: null } });
    await o.press('منح الدخول');
    expect(o.text()).toContain('يسجّل به الدخول، ويُحفظ في ملفه');
    await o.press('منح الدخول');
    expect(o.alert()).toBe('اكتب البريد الإلكتروني. به يسجّل الموظف الدخول.');
    o.silent();
    await o.type('البريد الإلكتروني', ' new@example.org ');
    await o.press('منح الدخول');
    expect(await o.answer(MAIL)).toEqual({
      firstNameAr: 'مروة',
      lastNameAr: 'حسن',
      departmentId: 'd1',
      hireDate: '2021-02-01',
      dateOfBirth: '1990-05-21',
      email: 'new@example.org',
      phoneNumber: '01000001018',
      address: 'سنورس',
      notes: 'ملاحظة',
    });
    await o.answer(GENERATED, { password: 'Kp-1234-xyz' });
    expect(o.text()).toContain('يدخل بالبريد new@example.org');
    await o.press('تم');
    await o.press('الملف');
    expect(o.text()).toContain('new@example.org');
  });

  it('without an e-mail, one who may not edit the file is told so, and is not offered a window that cannot work', async () => {
    const o = await open({ held: without(P.update), over: { email: null } });
    expect(o.buttons()).not.toContain('منح الدخول');
    expect(o.text()).toContain('لا بريد إلكترونيًا في ملفه');
  });

  it('the role is optional: without one, the window says the person will see no page, and offers «إسناد دور»', async () => {
    const o = await open();
    await o.press('منح الدخول');
    expect(o.options()).toEqual(['اختر الدور (يمكن لاحقًا)', 'محاسب', 'باحث اجتماعي']);
    await o.press('منح الدخول');
    await o.answer(GENERATED, { password: 'Kp-1234-xyz' });
    o.silent();
    expect(o.text()).toContain('ليس له دور بعد، فلن يرى أي صفحة.');
    await o.press('إسناد دور');
    expect(o.title()).toBe('إسناد دور');
    expect(o.root.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    expect(o.text()).not.toContain('Kp-1234-xyz');
    await o.type('الدور', 'r2');
    await o.press('إسناد الدور');
    await o.answer(GIVE);
    expect(o.title()).toBe('مروة حسن');
    expect(o.root.querySelector('.rec-roles')?.textContent).toContain('باحث اجتماعي');
  });

  it('offers only the roles the user may give, with the sign-in and after it', async () => {
    const o = await open({ all: [role('r0', 'مدير النظام', false), ...BOTH] });
    await o.press('منح الدخول');
    expect(o.options()).toEqual(['اختر الدور (يمكن لاحقًا)', 'محاسب', 'باحث اجتماعي']);
    await o.press('منح الدخول');
    await o.answer(GENERATED, { password: 'Kp-1234-xyz' });
    await o.press('إسناد دور');
    expect(o.options()).toEqual(['اختر الدور', 'محاسب', 'باحث اجتماعي']);
  });

  it('who may give none of the roles sees no role field and no «إسناد دور» in the step, and still gives the sign-in', async () => {
    const o = await open({ all: BOTH.map((r) => ({ ...r, mayGive: false })) });
    await o.press('منح الدخول');
    expect(o.reads).toContain('/api/roles');
    expect(o.field('الدور')).toBeNull();
    expect(o.text()).not.toContain('تعذّر تحميل الأدوار');
    await o.press('منح الدخول');
    await o.answer(GENERATED, { password: 'Kp-1234-xyz' });
    expect(o.text()).toContain('ليس له دور بعد، فلن يرى أي صفحة.');
    expect(o.buttons()).not.toContain('إسناد دور');
  });

  it('e-mail, sign-in and role go out one after the other, each only once the one before is done', async () => {
    const o = await open({ over: { email: null } });
    await o.press('منح الدخول');
    await o.type('البريد الإلكتروني', 'new@example.org');
    await o.type('الدور', 'r2');
    expect(o.text()).toContain('وصف باحث اجتماعي');
    await o.press('منح الدخول');
    await o.answer(MAIL);
    await o.answer(GENERATED, { password: 'Kp-1234-xyz' });
    await o.answer(GIVE);
    o.silent();
    expect(o.title()).toBe('فُتح الدخول');
    expect(o.text()).toContain('Kp-1234-xyz');
    expect(o.text()).toContain('أُسند إليه دور «باحث اجتماعي»');
    expect(o.text()).not.toContain('ليس له دور بعد');
    await o.press('تم');
    expect(o.root.querySelector('.rec-roles')?.textContent).toContain('باحث اجتماعي');
  });

  it('names the earlier roles that come back, and does not offer them again', async () => {
    const o = await open({ earlier: [role('r1', 'محاسب')] });
    await o.press('منح الدخول');
    expect(o.text()).toContain('أدواره السابقة ترجع معه: محاسب.');
    expect(o.options()).toEqual(['بلا دور إضافي', 'باحث اجتماعي']);
    await o.press('منح الدخول');
    await o.answer(GENERATED, { password: 'Kp-1234-xyz' });
    expect(o.text()).not.toContain('ليس له دور بعد');
  });

  it('the role shows only to who may give roles and may list them, and nothing they may not read is asked for', async () => {
    for (const gone of [P.assign, P.roles]) {
      const o = await open({ held: without(gone), earlier: [role('r1', 'محاسب')] });
      await o.press('منح الدخول');
      expect(o.field('الدور')).toBeNull();
      expect(o.text().includes('أدواره السابقة ترجع معه: محاسب.')).toBe(gone === P.roles);
      expect(o.text().includes('أدواره السابقة، إن وُجدت، ترجع معه.')).toBe(gone === P.assign);
      expect(o.text()).not.toContain('تعذّر تحميل الأدوار');
      expect(o.reads).not.toContain('/api/roles');
      expect(o.reads.includes('/api/employees/e1/roles')).toBe(gone === P.roles);
      await o.press('منح الدخول');
      await o.answer(GENERATED, { password: 'Kp-1234-xyz' });
      expect(o.text()).toContain('Kp-1234-xyz');
      expect(o.buttons()).not.toContain('إسناد دور');
      TestBed.resetTestingModule();
    }
  });

  it('until the roles the person has are read, says that they load and offers none; then names them and offers the others', async () => {
    const o = await open({ earlier: [role('r1', 'محاسب')], heldRead: 'waits' });
    await o.press('منح الدخول');
    expect(o.field('الدور')).toBeNull();
    const step = (): string => o.root.querySelector('app-employee-grant-step')!.textContent!;
    expect(step()).toContain('جارٍ تحميل الأدوار…');
    expect(step()).not.toContain('إن وُجدت');
    await o.late();
    expect(step()).not.toContain('جارٍ تحميل الأدوار…');
    expect(step()).toContain('أدواره السابقة ترجع معه: محاسب.');
    expect(o.options()).toEqual(['بلا دور إضافي', 'باحث اجتماعي']);
  });

  it('when the roles the person has cannot be read, offers none, says that earlier ones come back, and still gives the sign-in', async () => {
    const o = await open({ earlier: [role('r1', 'محاسب')], heldRead: 'fails' });
    await o.press('منح الدخول');
    expect(o.field('الدور')).toBeNull();
    const step = o.root.querySelector('app-employee-grant-step')!;
    expect(step.textContent).toContain('تعذّر تحميل الأدوار. امنح الدخول الآن، وأسند الدور لاحقًا.');
    expect(step.textContent).toContain('أدواره السابقة، إن وُجدت، ترجع معه.');
    await o.press('منح الدخول');
    await o.answer(GENERATED, { password: 'Kp-1234-xyz' });
    o.silent();
    expect(o.title()).toBe('فُتح الدخول');
    expect(o.text()).not.toContain('ليس له دور بعد');
  });

  it('a list of roles that cannot be read does not hold up the sign-in', async () => {
    const o = await open({ rolesFail: true });
    await o.press('منح الدخول');
    expect(o.field('الدور')).toBeNull();
    expect(o.text()).toContain('تعذّر تحميل الأدوار');
    await o.press('منح الدخول');
    await o.answer(GENERATED, { password: 'Kp-1234-xyz' });
    expect(o.title()).toBe('فُتح الدخول');
  });

  describe('when a call fails', () => {
    const start = async () => {
      const o = await open({ over: { email: null } });
      await o.press('منح الدخول');
      await o.type('البريد الإلكتروني', 'new@example.org');
      await o.type('الدور', 'r2');
      return o;
    };

    it('the e-mail: nothing was done, what was chosen stays, and it can be corrected', async () => {
      const o = await start();
      await o.press('منح الدخول');
      await o.answer(MAIL, null, 'البريد الإلكتروني مستخدم بالفعل لموظف آخر.');
      o.silent();
      expect(o.alert()).toBe('البريد الإلكتروني مستخدم بالفعل لموظف آخر.');
      expect(o.title()).toBe('منح الدخول');
      expect(o.text()).not.toContain('حُفظ البريد');
      expect((o.field('الدور') as HTMLSelectElement).value).toBe('r2');
      expect(o.listReads()).toBe(0);
      await o.type('البريد الإلكتروني', 'other@example.org');
      await o.press('منح الدخول');
      expect(await o.answer(MAIL)).toMatchObject({ email: 'other@example.org' });
    });

    it('the sign-in: the e-mail stays saved and is not sent again, with either password', async () => {
      for (const [how, call] of [['يختارها النظام', GENERATED], ['أكتبها أنا', GRANT]] as const) {
        const o = await start();
        await o.choose(how);
        if (call === GRANT) await o.type('كلمة المرور', 'Abcd1234');
        await o.press('منح الدخول');
        await o.answer(MAIL);
        await o.answer(call, null, 'رفض الخادم.');
        o.silent();
        expect(o.alert()).toBe('رفض الخادم.');
        expect(o.text()).toContain('حُفظ البريد الإلكتروني في ملفه.');
        expect(o.field('البريد الإلكتروني')).toBeNull();
        expect(o.text()).toContain('يدخل بالبريد new@example.org');
        if (call === GRANT) expect((o.field('كلمة المرور') as HTMLInputElement).value).toBe('Abcd1234');
        expect(o.listReads()).toBe(1);
        await o.press('منح الدخول');
        await o.answer(call, { password: 'Kp-1234-xyz' });
        await o.answer(GIVE);
        expect(o.title()).toBe('فُتح الدخول');
        TestBed.resetTestingModule();
      }
    });

    it('left after the e-mail alone: the file shows it', async () => {
      const o = await start();
      await o.press('منح الدخول');
      await o.answer(MAIL);
      await o.answer(GENERATED, null, 'رفض الخادم.');
      await o.press('رجوع');
      await o.press('الملف');
      expect(o.text()).toContain('new@example.org');
    });

    it('the role: the password stays on screen, the window says what was done, and offers the role alone', async () => {
      const o = await start();
      await o.press('منح الدخول');
      await o.answer(MAIL);
      await o.answer(GENERATED, { password: 'Kp-1234-xyz' });
      await o.answer(GIVE, null, 'هذا الدور فيه صلاحيات لا تملكها.');
      o.silent();
      expect(o.alert()).toBe('هذا الدور فيه صلاحيات لا تملكها.');
      for (const said of ['Kp-1234-xyz', 'حُفظ البريد الإلكتروني في ملفه.', 'فُتح الدخول.', 'لم يُسند الدور بعد.']) expect(o.text()).toContain(said);
      expect(o.buttons()).toEqual(expect.arrayContaining(['نسخ', 'إسناد الدور', 'إنهاء دون الدور']));
      expect(o.buttons()).not.toContain('منح الدخول');
      expect(o.field('الدور')).not.toBeNull();
      await o.press('إسناد الدور');
      await o.answer(GIVE, null, 'مرة أخرى.');
      expect(o.text()).toContain('Kp-1234-xyz');
      await o.type('الدور', '');
      await o.press('إسناد الدور');
      expect(o.alert()).toBe('اختر الدور.');
      o.silent();
      await o.type('الدور', 'r2');
      await o.press('إسناد الدور');
      await o.answer(GIVE);
      o.silent();
      expect(o.text()).toContain('أُسند إليه دور «باحث اجتماعي»');
      expect(o.text()).toContain('Kp-1234-xyz');
      expect(o.buttons()).toContain('تم');
    });

    it('the role, after a typed password: the window says that the typed one is saved', async () => {
      const o = await open();
      await o.press('منح الدخول');
      await o.choose('أكتبها أنا');
      await o.type('كلمة المرور', 'Abcd1234');
      await o.type('الدور', 'r2');
      await o.press('منح الدخول');
      await o.answer(GRANT);
      await o.answer(GIVE, null, 'رفض الخادم.');
      expect(o.text()).toContain('حُفظت كلمة المرور التي كتبتها.');
      await o.press('إنهاء دون الدور');
      expect(o.text()).toContain('مفعّل');
    });

    it('a connection that drops while the system chooses the password: says that sign-in may be on, and the way out', async () => {
      const o = await open();
      await o.press('منح الدخول');
      await o.press('منح الدخول');
      await o.answer(GENERATED, null, 0);
      expect(o.alert()).toContain('انقطع الاتصال قبل وصول الرد');
      expect(o.alert()).toContain('إعادة تعيين كلمة المرور');
      const before = o.reads.filter((r) => r === '/api/employees/e1').length;
      await o.press('رجوع');
      expect(o.reads.filter((r) => r === '/api/employees/e1').length).toBe(before + 1);
    });
  });

  it('nothing leaves the window while it saves; another person opens without the password of the last one', async () => {
    const o = await open();
    await o.press('منح الدخول');
    await o.press('منح الدخول');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await o.press('إغلاق');
    expect(TestBed.inject(Router).url).toBe('/employees?open=e1');
    await o.answer(GENERATED, { password: 'Kp-1234-xyz' });
    expect(o.text()).toContain('Kp-1234-xyz');
    await TestBed.inject(Router).navigateByUrl('/employees?open=e2');
    await o.settle();
    expect(o.title()).toBe('هند حسن');
    expect(o.text()).not.toContain('Kp-1234-xyz');
  });

  it('works the same from the page, in a window at the side of it', async () => {
    const o = await open({ url: '/employees/e1' });
    await o.press('منح الدخول');
    expect(o.title()).toBe('منح الدخول');
    await o.press('منح الدخول');
    await o.answer(GENERATED, { password: 'Kp-1234-xyz' });
    expect(o.text()).toContain('Kp-1234-xyz');
    await o.press('تم');
    expect(o.root.querySelector('[role="dialog"]')).toBeNull();
    expect(o.text()).not.toContain('Kp-1234-xyz');
    expect(o.text()).toContain('مفعّل');
  });

  it('on the page, «إسناد دور» after it opens the step of the role in the window at the side', async () => {
    const o = await open({ url: '/employees/e1' });
    await o.press('منح الدخول');
    await o.press('منح الدخول');
    await o.answer(GENERATED, { password: 'Kp-1234-xyz' });
    await o.press('إسناد دور');
    expect(o.title()).toBe('إسناد دور');
    expect(o.root.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    await o.type('الدور', 'r2');
    await o.press('إسناد الدور');
    await o.answer(GIVE);
    expect(o.root.querySelector('[role="dialog"]')).toBeNull();
    expect(o.root.querySelector('.rec-roles')?.textContent).toContain('باحث اجتماعي');
  });

  it('is offered only for a person who is «نشط», without sign-in, to who may give it and may act on them', async () => {
    const offered = async (setup: Setup): Promise<boolean> => {
      const { buttons } = await open(setup);
      TestBed.resetTestingModule();
      return buttons().includes('منح الدخول');
    };
    expect(await offered({})).toBe(true);
    for (const employmentStatus of ['Inactive', 'Suspended', 'Terminated']) expect(await offered({ over: { employmentStatus } })).toBe(false);
    expect(await offered({ over: { hasSystemAccess: true } })).toBe(false);
    expect(await offered({ over: { mayManage: false } })).toBe(false);
    expect(await offered({ held: without(P.grant) })).toBe(false);
    const why = async (held: readonly string[], employmentStatus: string): Promise<string> => {
      const { root } = await open({ held, over: { employmentStatus } });
      const said = root.querySelector('[data-testid="emp-no-grant"]')!.textContent!.trim();
      TestBed.resetTestingModule();
      return said;
    };
    const mayStatus = [...ALL, 'HR.Employees.ChangeStatus'];
    expect(await why(mayStatus, 'Suspended')).toBe('الدخول للموظف النشط فقط. غيّر الحالة أولًا.');
    expect(await why(mayStatus, 'Terminated')).toBe('الدخول للموظف النشط فقط.');
    expect(await why(ALL, 'Suspended')).toBe('الدخول للموظف النشط فقط.');
  });
});

describe('a person who has sign-in', () => {
  const MAY = [...ALL, 'HR.Employees.ResetPassword', 'HR.Employees.Unlock', 'HR.Employees.RevokeAccess'];
  const but = (gone: string): string[] => MAY.filter((p) => p !== `HR.Employees.${gone}`);
  const LOCKED = '2999-01-01T00:00:00Z';
  const signedIn = (setup: Setup = {}) => open({ held: MAY, earlier: [role('r1', 'محاسب')], ...setup, over: { hasSystemAccess: true, ...setup.over } });
  const card = (o: { readonly root: HTMLElement }): string => o.root.querySelector('[data-testid="emp-sign-in"]')!.textContent!.replace(/\s+/g, ' ');

  beforeEach(() => {
    window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('the card says in one sentence what the sign-in is now', async () => {
    const said = async (over: Partial<EmployeeDetail>): Promise<string> => {
      const text = card(await signedIn({ over }));
      TestBed.resetTestingModule();
      return text;
    };
    expect(await said({})).toContain('يدخل بالبريد marwa@example.org');
    expect(await said({ mustChangePassword: true })).toContain('يغيّر كلمة المرور المؤقتة عند أول دخول.');
    expect(await said({ hasSystemAccess: false })).toContain('يعمل في الجمعية ولا يدخل النظام. هذا عادي لمن لا يحتاج إليه.');
  });

  describe('«إعادة تعيين كلمة المرور»', () => {
    it('the system chooses the password: a step of the window that says what happens, and shows it once', async () => {
      const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
      const logged = [vi.spyOn(console, 'log'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')];
      const o = await signedIn();
      await o.press('إعادة تعيين كلمة المرور');
      expect(o.title()).toBe('إعادة تعيين كلمة المرور');
      expect(o.root.querySelectorAll('[role="dialog"]')).toHaveLength(1);
      expect(o.text()).toContain('تُغلق جلساته المفتوحة، ولا تعمل كلمة المرور القديمة بعدها.');
      o.silent();
      await o.press('إعادة التعيين');
      await o.answer(RESET_GENERATED, { password: 'Kp-1234-xyz' });
      o.silent();
      expect(o.title()).toBe('أُعيد تعيين كلمة المرور');
      for (const said of ['تظهر الآن فقط', 'Kp-1234-xyz', 'يدخل بالبريد marwa@example.org', 'ويغيّر كلمة المرور عند أول دخول']) expect(o.text()).toContain(said);
      expect(document.activeElement?.textContent).toContain('Kp-1234-xyz');
      expect(o.listReads()).toBe(1);
      await o.press('نسخ');
      expect(writeText).toHaveBeenCalledWith('Kp-1234-xyz');
      await o.press('تم');
      expect(o.text()).not.toContain('Kp-1234-xyz');
      expect(card(o)).toContain('يغيّر كلمة المرور المؤقتة عند أول دخول.');
      const kept = JSON.stringify([logged.map((l) => l.mock.calls), { ...localStorage }, { ...sessionStorage }, TestBed.inject(Router).url]);
      expect(kept).not.toContain('Kp-1234-xyz');
    });

    it('a typed password: a weak one is refused with the rule before anything is sent, and it is never shown', async () => {
      const o = await signedIn();
      await o.press('إعادة تعيين كلمة المرور');
      await o.choose('أكتبها أنا');
      expect(o.text()).toContain(RULE);
      await o.press('إعادة التعيين');
      expect(o.alert()).toBe('اكتب كلمة المرور.');
      await o.type('كلمة المرور', 'abcd1234');
      await o.press('إعادة التعيين');
      expect(o.alert()).toBe(`كلمة المرور ${RULE}`);
      o.silent();
      await o.type('كلمة المرور', 'Abcd1234');
      await o.press('إعادة التعيين');
      expect(await o.answer(RESET)).toEqual({ newPassword: 'Abcd1234' });
      expect(o.title()).toBe('أُعيد تعيين كلمة المرور');
      expect(o.text()).toContain('حُفظت كلمة المرور التي كتبتها.');
      expect(o.text()).not.toContain('Abcd1234');
      expect(o.buttons()).not.toContain('نسخ');
    });

    it('a refusal shows the sentence of the server, keeps what was typed, and can be sent again', async () => {
      const o = await signedIn();
      await o.press('إعادة تعيين كلمة المرور');
      await o.choose('أكتبها أنا');
      await o.type('كلمة المرور', 'Abcd1234');
      await o.press('إعادة التعيين');
      await o.answer(RESET, null, 'لا يمكنك إدارة هذا الموظف.');
      expect(o.alert()).toBe('لا يمكنك إدارة هذا الموظف.');
      expect((o.field('كلمة المرور') as HTMLInputElement).value).toBe('Abcd1234');
      expect(o.listReads()).toBe(0);
      await o.press('إعادة التعيين');
      await o.answer(RESET);
      expect(o.title()).toBe('أُعيد تعيين كلمة المرور');
    });

    it('a connection that drops: says that the password may have changed, and pressing again shows a new one', async () => {
      const o = await signedIn();
      await o.press('إعادة تعيين كلمة المرور');
      await o.press('إعادة التعيين');
      await o.answer(RESET_GENERATED, null, 0);
      expect(o.alert()).toBe('انقطع الاتصال قبل وصول الرد، وقد يكون التغيير تم دون أن تصلك كلمة المرور. اضغط «إعادة التعيين» مرة أخرى لتظهر لك كلمة جديدة.');
      expect(o.listReads()).toBe(1);
      await o.press('إعادة التعيين');
      await o.answer(RESET_GENERATED, { password: 'Kp-5678-xyz' });
      expect(o.text()).toContain('Kp-5678-xyz');
    });

    describe("on one's own file", () => {
      const TO_SIGN_IN = 'الانتقال إلى صفحة الدخول';
      const QUESTION = 'كلمة المرور لن تظهر مرة أخرى';
      type Opened = Awaited<ReturnType<typeof open>>;
      const address = (): string => TestBed.inject(Router).url;
      /** Signed in as the person of the file, at the step. */
      const own = async (url?: string): Promise<Opened> => {
        const o = await signedIn({ me: 'e1', ...(url ? { url } : {}) });
        TestBed.inject(TokenStore).set({ accessToken: 'h.e30.s', accessTokenExpiresAt: '2999-01-01T00:00:00Z', sessionExpiresAt: '2999-01-01T00:00:00Z', mustChangePassword: false });
        await o.press('إعادة تعيين كلمة المرور');
        return o;
      };
      const chosen = async (url?: string): Promise<Opened> => {
        const o = await own(url);
        await o.press('إعادة التعيين');
        await o.answer(RESET_GENERATED, { password: 'Kp-1234-xyz' });
        return o;
      };
      const escape = async (o: Opened): Promise<void> => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await o.settle();
      };
      /** The buttons at the foot of the step. */
      const foot = (o: Opened): string[] => [...o.root.querySelectorAll('.rec-foot button')].map((b) => b.textContent!.trim());

      it('the system chooses the password: it stays on screen with «نسخ», and nothing more is asked of the server', async () => {
        const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
        const o = await own();
        expect([...o.root.querySelectorAll('.ams-choice strong')].map((c) => c.textContent)).toEqual(['يختارها النظام', 'أكتبها أنا']);
        expect(o.text()).toContain('تُغلق جلستك على كل الأجهزة');
        expect(o.text()).not.toContain('للموظف');
        const before = o.reads.length;
        await o.press('إعادة التعيين');
        await o.answer(RESET_GENERATED, { password: 'Kp-1234-xyz' });
        for (const said of ['Kp-1234-xyz', 'خرجت من النظام على كل الأجهزة', 'ادخل من جديد بالبريد marwa@example.org وبكلمة المرور هذه']) expect(o.text()).toContain(said);
        await o.press('نسخ');
        expect(writeText).toHaveBeenCalledWith('Kp-1234-xyz');
        o.silent();
        expect(o.reads).toHaveLength(before);
        expect(o.listReads()).toBe(0);
        expect(foot(o)).toEqual([TO_SIGN_IN]);
        expect(address()).toBe('/employees?open=e1');
      });

      it('its one button goes to the sign-in page at once, signed out, and the password is gone', async () => {
        const o = await chosen();
        const before = o.reads.length;
        await o.press(TO_SIGN_IN);
        expect(address()).toBe('/login');
        expect(TestBed.inject(TokenStore).isAuthenticated()).toBe(false);
        expect(o.text()).not.toContain('Kp-1234-xyz');
        o.silent();
        expect(o.reads).toHaveLength(before);
      });

      it('a typed password ends the same way, and is not shown', async () => {
        const o = await own();
        await o.choose('أكتبها أنا');
        await o.type('كلمة المرور', 'Abcd1234');
        await o.press('إعادة التعيين');
        const before = o.reads.length;
        expect(await o.answer(RESET)).toEqual({ newPassword: 'Abcd1234' });
        for (const said of ['خرجت من النظام على كل الأجهزة', 'وبكلمة المرور التي كتبتها']) expect(o.text()).toContain(said);
        expect(o.text()).not.toContain('Abcd1234');
        expect(o.buttons()).not.toContain('نسخ');
        expect(foot(o)).toEqual([TO_SIGN_IN]);
        o.silent();
        expect(o.reads).toHaveLength(before);
        expect(o.listReads()).toBe(0);
        // Nothing would be lost, so nothing is asked.
        await escape(o);
        expect(address()).toBe('/login');
      });

      it.each(['رجوع', 'إغلاق', 'Escape'])('leaving by «%s» asks first; staying keeps the password, leaving goes to the sign-in page', async (way) => {
        const o = await chosen();
        const before = o.reads.length;
        const leave = (): Promise<void> => (way === 'Escape' ? escape(o) : o.press(way));
        await leave();
        expect(o.title()).toBe(QUESTION);
        await o.press('العودة إلى كلمة المرور');
        expect(o.title()).toBe('أُعيد تعيين كلمة المرور');
        expect(o.text()).toContain('Kp-1234-xyz');
        await leave();
        await o.press('الخروج دونها');
        expect(address()).toBe('/login');
        o.silent();
        expect(o.reads).toHaveLength(before);
      });

      it('on the page, a link or Back asks too, and leads nowhere while the answer is on its way', async () => {
        const o = await own('/employees/e1');
        await o.press('إعادة التعيين');
        await TestBed.inject(Router).navigateByUrl('/home');
        expect(address()).toBe('/employees/e1');
        await o.answer(RESET_GENERATED, { password: 'Kp-1234-xyz' });
        await TestBed.inject(Router).navigateByUrl('/home');
        await o.settle();
        expect(address()).toBe('/employees/e1');
        expect(o.title()).toBe(QUESTION);
        expect(o.text()).toContain('Kp-1234-xyz');
        await o.press('الخروج دونها');
        expect(address()).toBe('/login');
      });

      it('Back to the sign-in page, which no page may hold up, arrives signed out and able to sign in', async () => {
        await chosen('/employees/e1');
        await TestBed.inject(Router).navigateByUrl('/login');
        expect(address()).toBe('/login');
        expect(TestBed.inject(TokenStore).isAuthenticated()).toBe(false);
        expect(TestBed.inject(TokenStore).endedHere).toBe(false);
      });

      it('closing the tab or a reload asks while the password is on screen, and not before', async () => {
        const o = await own();
        const closing = (): boolean => {
          const event = new Event('beforeunload', { cancelable: true });
          window.dispatchEvent(event);
          return event.defaultPrevented;
        };
        expect(closing()).toBe(false);
        await o.press('إعادة التعيين');
        await o.answer(RESET_GENERATED, { password: 'Kp-1234-xyz' });
        expect(closing()).toBe(true);
      });

      it('the idle clock does not take the password away', async () => {
        const o = await own();
        const ended = vi.fn();
        TestBed.inject(IdleService).start(ended);
        await o.press('إعادة التعيين');
        await o.answer(RESET_GENERATED, { password: 'Kp-1234-xyz' });
        vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 31 * 60_000);
        await new Promise((r) => setTimeout(r, 1100));
        expect(ended).not.toHaveBeenCalled();
      });

      it('a refusal stays in the step, and the session goes on', async () => {
        const o = await own();
        await o.press('إعادة التعيين');
        await o.answer(RESET_GENERATED, null, 'رفض الخادم.');
        expect(o.alert()).toBe('رفض الخادم.');
        await o.press('رجوع');
        expect(o.title()).toBe('مروة حسن');
        expect(TestBed.inject(TokenStore).isAuthenticated()).toBe(true);
      });

      it('no answer: says what may have happened and what to do, and reads nothing that would send the user away before that', async () => {
        const o = await own();
        const before = o.reads.length;
        await o.press('إعادة التعيين');
        await o.answer(RESET_GENERATED, null, 0);
        expect(o.alert()).toContain('انقطع الاتصال قبل وصول الرد، وقد يكون التغيير تم دون أن تصلك كلمة المرور.');
        expect(o.alert()).toContain('إن ظهرت لك صفحة الدخول فقد تغيّرت، فاطلب ممن يدير حسابات الموظفين أن يعيد تعيينها.');
        expect(o.reads).toHaveLength(before);
        expect(o.listReads()).toBe(0);
      });
    });

    it('works the same from the page, in a window at the side of it', async () => {
      const o = await signedIn({ url: '/employees/e1' });
      await o.press('إعادة تعيين كلمة المرور');
      await o.press('إعادة التعيين');
      await o.answer(RESET_GENERATED, { password: 'Kp-1234-xyz' });
      expect(o.text()).toContain('Kp-1234-xyz');
      await o.press('تم');
      expect(o.root.querySelector('[role="dialog"]')).toBeNull();
      expect(o.text()).not.toContain('Kp-1234-xyz');
    });
  });

  describe('a locked account', () => {
    it('says why it is locked and that it opens by itself, and «فك القفل» opens it at once', async () => {
      const o = await signedIn({ over: { lockoutEnd: LOCKED } });
      expect(card(o)).toContain('مقفل مؤقتًا');
      expect(card(o)).toContain('أخطأ في كلمة المرور خمس مرات. يُفتح وحده بعد نصف ساعة، أو تفك أنت القفل.');
      await o.press('فك القفل');
      await o.answer(UNLOCK);
      expect(card(o)).not.toContain('مقفل');
      expect(card(o)).toContain('مفعّل');
      expect(o.buttons()).not.toContain('فك القفل');
      expect(o.listReads()).toBe(1);
      expect(document.activeElement?.getAttribute('role')).toBe('tab');
    });

    it('who may not unlock still reads why, with no button and no word of one', async () => {
      const setups: readonly Setup[] = [{ held: but('Unlock') }, { over: { mayManage: false } }];
      for (const setup of setups) {
        const o = await signedIn({ ...setup, over: { ...setup.over, lockoutEnd: LOCKED } });
        expect(card(o)).toContain('أخطأ في كلمة المرور خمس مرات. يُفتح وحده بعد نصف ساعة.');
        expect(card(o)).not.toContain('تفك');
        expect(o.buttons()).not.toContain('فك القفل');
        TestBed.resetTestingModule();
      }
    });

    it('is not locked any more once the half hour is over', async () => {
      const o = await signedIn({ over: { lockoutEnd: '2020-01-01T00:00:00Z' } });
      expect(card(o)).not.toContain('مقفل');
      expect(o.buttons()).not.toContain('فك القفل');
    });

    it('a refusal shows by the button, which stays', async () => {
      const o = await signedIn({ over: { lockoutEnd: LOCKED } });
      await o.press('فك القفل');
      await o.answer(UNLOCK, null, 'رفض الخادم.');
      expect(o.alert()).toBe('رفض الخادم.');
      expect(o.buttons()).toContain('فك القفل');
    });
  });

  describe('«إلغاء الدخول»', () => {
    it('asks first and says what happens; «رجوع» sends nothing', async () => {
      const o = await signedIn();
      await o.press('إلغاء الدخول');
      expect(o.title()).toBe('إلغاء الدخول');
      expect(o.text()).toContain('لن يدخل مروة حسن النظام، وتُغلق جلساته المفتوحة خلال دقيقة. أدواره تبقى محفوظة إن مُنح الدخول من جديد.');
      await o.press('رجوع');
      o.silent();
      expect(o.title()).toBe('مروة حسن');
      expect(card(o)).toContain('مفعّل');
    });

    it('then turns it off, and the roles stay', async () => {
      const o = await signedIn();
      await o.press('إلغاء الدخول');
      await o.press('إلغاء الدخول');
      await o.answer(REVOKE);
      expect(o.title()).toBe('مروة حسن');
      expect(card(o)).toContain('بلا دخول');
      expect(o.root.querySelector('.rec-roles')?.textContent).toContain('محاسب');
      expect(o.buttons()).toContain('منح الدخول');
      expect(o.listReads()).toBe(1);
      expect(document.activeElement?.getAttribute('role')).toBe('tab');
    });

    it('the last person who can manage permissions: the sentence of the server shows in the question, which stays', async () => {
      const o = await signedIn();
      await o.press('إلغاء الدخول');
      await o.press('إلغاء الدخول');
      await o.answer(REVOKE, null, 'لا بد من شخص يدير الصلاحيات.');
      expect(o.title()).toBe('إلغاء الدخول');
      expect([...o.root.querySelectorAll('[role="alert"]')].map((a) => a.textContent!.trim())).toEqual(['لا بد من شخص يدير الصلاحيات.']);
      await o.press('رجوع');
      expect(o.alert()).toBe('');
      expect(card(o)).toContain('مفعّل');
    });
  });

  it("each button shows only to who may use it on this person, and never to turn off one's own sign-in", async () => {
    const [unlock, reset, off] = ['فك القفل', 'إعادة تعيين كلمة المرور', 'إلغاء الدخول'];
    const offered = async (setup: Setup): Promise<string[]> => {
      const { buttons } = await signedIn({ ...setup, over: { ...setup.over, lockoutEnd: LOCKED } });
      TestBed.resetTestingModule();
      // «فك القفل» is by the sign-in and on the need at the top of the window.
      return [...new Set(buttons().filter((b) => [unlock, reset, off].includes(b)))];
    };
    expect(await offered({})).toEqual([unlock, reset, off]);
    expect(await offered({ held: but('Unlock') })).toEqual([reset, off]);
    expect(await offered({ held: but('ResetPassword') })).toEqual([unlock, off]);
    expect(await offered({ held: but('RevokeAccess') })).toEqual([unlock, reset]);
    expect(await offered({ me: 'e1' })).toEqual([unlock, reset]);
    expect(await offered({ over: { mayManage: false } })).toEqual([]);
    expect(await offered({ over: { hasSystemAccess: false } })).toEqual([]);
  });
});
