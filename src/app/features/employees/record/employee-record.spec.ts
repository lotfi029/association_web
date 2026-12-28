import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, input, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { drawerParam } from '@core/router/drawer-param';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import type { EmployeeDetail } from '../models/employee.model';
import { EmployeeProfilePage } from '../profile/employee-profile-page';
import { EmployeeRecord } from './employee-record';

@Component({ selector: 'app-exceptions-stub', template: '<p>استثناءات {{ employee() }} {{ personName() }} {{ readOnly() }}</p><input aria-label="علامة" />' })
class ExceptionsStub {
  readonly employee = input<string | null>(null);
  readonly personName = input('');
  readonly readOnly = input(false);
}

/** The list, as far as the window is concerned: the open person is in the address. */
@Component({
  imports: [EmployeeRecord],
  template: `<app-employee-record [employeeId]="opened.id()" (closed)="opened.close()" (changed)="reads = reads + 1" />`,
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
  ...over,
});
const ROLES = [{ id: 'r1', name: 'Accountant', nameAr: 'محاسب', description: 'يسجل الحركات', isSystemRole: true }];

const E = 'HR.Employees.';
const HR = [...['View', 'Update', 'UpdateIdentity', 'ChangeStatus', 'GrantAccess', 'RevokeAccess', 'ResetPassword', 'Unlock', 'AssignRoles'].map((p) => E + p), 'Identity.Roles.View'];
const ADMIN = [...HR, `${E}AssignPermissions`];
const MANAGER = [`${E}View`];

async function open(held: readonly string[], { url = '/employees?open=e1', me = 'me', people = { e1: person() } as Record<string, EmployeeDetail> } = {}) {
  const data = { overrides: () => Promise.resolve(ExceptionsStub) };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([
        { path: 'employees', component: ListHost, data, providers: [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }] },
        { path: 'employees/:id', component: EmployeeProfilePage, data, providers: [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }] },
      ]),
      { provide: PermissionService, useValue: { employeeId: signal(me), has: (p: string) => held.includes(p) } },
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
        const [, id, rest] = /^\/api\/employees\/([^/]+)(\/roles)?$/.exec(r.request.url) ?? [];
        if (!id) r.flush([]);
        else if (!people[id]) r.flush({ title: 'Employee.NotFound' }, { status: 404, statusText: 'x' });
        else r.flush(rest ? ROLES : people[id]);
      }
    }
    harness.detectChanges();
  };
  await settle();
  const buttons = (): string[] => [...root.querySelectorAll('button')].map((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').replace(/\s+/g, ' ').trim());
  const press = async (name: string): Promise<void> => {
    const found = [...root.querySelectorAll<HTMLElement>('button')].filter((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').replace(/\s+/g, ' ').trim() === name).at(-1);
    if (!found) throw new Error(`no button «${name}» among ${buttons().join(' | ')}`);
    found.click();
    await settle();
  };
  const facts = (): Record<string, string> =>
    Object.fromEntries([...root.querySelectorAll('.rec-facts > div')].map((d) => [d.querySelector('dt')!.textContent!.trim(), (d.querySelector('dd bdi') ?? d.querySelector('dd'))!.textContent!.trim()]));
  const tabs = (): string[] => [...root.querySelectorAll('[role="tab"]')].map((t) => t.textContent!.trim());
  return { harness, http, root, settle, press, buttons, facts, tabs, text: () => (root.textContent ?? '').replace(/\s+/g, ' '), why: () => root.querySelector('[data-testid="employee-why"]')?.textContent?.trim() ?? null };
}

const ACCOUNT = ['تغيير الحالة', 'إعادة تعيين كلمة المرور', 'إلغاء صلاحية الدخول', 'إسناد دور', 'إزالة دور محاسب'];

describe('EmployeeRecord', () => {
  beforeEach(() => {
    window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => TestBed.resetTestingModule());

  it('is the window of the list and the page, with the same tabs, facts and buttons', async () => {
    const seen: unknown[] = [];
    for (const url of ['/employees?open=e1', '/employees/e1']) {
      const { root, tabs, facts, buttons, press } = await open(ADMIN, { url });
      expect(root.querySelectorAll('[role="dialog"]')).toHaveLength(url.includes('?') ? 1 : 0);
      const file = facts();
      expect(buttons()).toEqual(expect.arrayContaining(['تعديل البيانات', 'تغيير الحالة']));
      await press('الدخول والأدوار');
      expect(buttons()).toEqual(expect.arrayContaining(ACCOUNT));
      seen.push([tabs(), file, facts(), root.querySelector('.rec-roles')?.textContent]);
      TestBed.resetTestingModule();
    }
    expect(seen[1]).toEqual(seen[0]);
    expect((seen[0] as unknown[])[0]).toEqual(['الملف', 'الدخول والأدوار', 'الصلاحيات الخاصة']);
  });

  it('«الملف» has the personal and the work facts, the number and the status in the header, and no kitchens', async () => {
    const { facts, root, text } = await open(ADMIN);
    expect(facts()).toMatchObject({ الاسم: 'منى السيد', 'الرقم القومي': '27205212310028', الهاتف: '—', 'الرقم الوظيفي': 'EMP_0004', القسم: 'الحسابات', 'الحالة الوظيفية': 'نشط' });
    const head = root.querySelector('[data-testid="drawer-head"]')!.textContent;
    for (const part of ['منى السيد', 'نشط', 'EMP_0004 · الحسابات']) expect(head).toContain(part);
    expect(text()).not.toContain('المطابخ');
  });

  it('shows «الصلاحيات الخاصة» only to who may manage exceptions; it opens once and keeps what was marked in it', async () => {
    expect((await open(HR)).tabs()).toEqual(['الملف', 'الدخول والأدوار']);
    TestBed.resetTestingModule();
    const { root, press } = await open(ADMIN);
    expect(root.querySelector('app-exceptions-stub')).toBeNull();
    await press('الصلاحيات الخاصة');
    expect(root.querySelector('app-exceptions-stub')?.textContent).toContain('استثناءات e1 منى السيد false');
    root.querySelector<HTMLInputElement>('app-exceptions-stub input')!.value = 'x';
    await press('الملف');
    expect(root.querySelector<HTMLElement>('[data-testid="employee-exceptions"]')!.hidden).toBe(true);
    await press('الصلاحيات الخاصة');
    expect(root.querySelector<HTMLElement>('[data-testid="employee-exceptions"]')!.hidden).toBe(false);
    expect(root.querySelector<HTMLInputElement>('app-exceptions-stub input')!.value).toBe('x');
  });

  it('a person who holds what the reader lacks: no button on their sign-in, status and roles, and a line says why', async () => {
    const { buttons, press, why } = await open(HR, { people: { e1: person({ mayManage: false }) } });
    expect(buttons()).toContain('تعديل البيانات');
    await press('الدخول والأدوار');
    expect(buttons().filter((b) => ACCOUNT.includes(b))).toEqual([]);
    expect(why()).toContain('يملك صلاحيات لا تملكها');
    TestBed.resetTestingModule();
    const locked = await open(HR, { people: { e1: person({ mayManage: false, lockoutEnd: '2999-01-01T00:00:00Z' }) } });
    await locked.press('الدخول والأدوار');
    expect(locked.buttons()).not.toContain('إلغاء القفل');
    TestBed.resetTestingModule();
    const without = await open(HR, { people: { e1: person({ mayManage: false, hasSystemAccess: false }) } });
    await without.press('الدخول والأدوار');
    expect(without.buttons().filter((b) => b.startsWith('منح'))).toEqual([]);
  });

  it('and their exceptions only show', async () => {
    const { press, root, why } = await open([...HR, `${E}AssignPermissions`], { people: { e1: person({ mayManage: false }) } });
    await press('الصلاحيات الخاصة');
    expect(root.querySelector('app-exceptions-stub')?.textContent).toContain('استثناءات e1 منى السيد true');
    expect(why()).toContain('أو صلاحياته');
  });

  it("one's own file says that one cannot change one's own roles, and has no button for it", async () => {
    const { buttons, press, why } = await open(ADMIN, { me: 'e1' });
    await press('الدخول والأدوار');
    expect(why()).toContain('هذا ملفك. لا يمكنك تغيير أدوارك');
    expect(buttons().filter((b) => ACCOUNT.includes(b))).toEqual(['إعادة تعيين كلمة المرور']);
  });

  it('a department manager reads the file and gets no button, no roles and no reason for what they never do', async () => {
    const { buttons, press, why, text } = await open(MANAGER, { people: { e1: person({ mayManage: false }) } });
    await press('الدخول والأدوار');
    expect(buttons()).toEqual(['فتح كصفحة', 'إغلاق', 'الملف', 'الدخول والأدوار']);
    expect(why()).toBeNull();
    expect(text()).not.toContain('محاسب');
  });

  it('reads as not found outside the scope, in the window and on the page, with no tab', async () => {
    for (const url of ['/employees?open=gone', '/employees/gone']) {
      const { root, tabs } = await open(ADMIN, { url });
      expect(root.querySelector('[data-testid="employee-missing"]')?.textContent).toContain('غير موجود أو خارج نطاقك');
      expect(tabs()).toEqual([]);
      TestBed.resetTestingModule();
    }
  });

  it('«فتح كصفحة» opens the page on the same tab, and closing leaves the address of the list', async () => {
    const { press, root } = await open(ADMIN);
    await press('الدخول والأدوار');
    await press('فتح كصفحة');
    expect(TestBed.inject(Router).url).toBe('/employees/e1?tab=access');
    expect(root.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toContain('الدخول والأدوار');
    TestBed.resetTestingModule();
    const again = await open(ADMIN);
    await again.press('إغلاق');
    expect(TestBed.inject(Router).url).toBe('/employees');
    expect(again.root.querySelector('[role="dialog"]')).toBeNull();
  });

  it('a tab in the address that the reader may not see opens «الملف»', async () => {
    const { root } = await open(HR, { url: '/employees/e1?tab=exceptions' });
    expect(root.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toContain('الملف');
    expect(root.querySelector('app-exceptions-stub')).toBeNull();
  });

  it('gives sign-in with a password shown once; it is gone with the window, and the list is read again', async () => {
    const { harness, http, press, settle, text } = await open(HR, { people: { e1: person({ hasSystemAccess: false }), e2: person({ id: 'e2' }) } });
    await press('الدخول والأدوار');
    await press('منح مع توليد كلمة مرور');
    http.expectOne({ method: 'POST', url: '/api/employees/e1/access/grant-with-generated-password' }).flush({ password: 'Kp-1234-xyz' });
    await settle();
    expect(text()).toContain('Kp-1234-xyz');
    expect((harness.routeDebugElement!.componentInstance as ListHost).reads).toBe(1);
    await TestBed.inject(Router).navigateByUrl('/employees?open=e2');
    await settle();
    await press('الدخول والأدوار');
    expect(text()).not.toContain('Kp-1234-xyz');
  });

  describe('one step deeper: the file, the numbers and the status', () => {
    const type = async (o: Awaited<ReturnType<typeof open>>, label: string, value: string): Promise<void> => {
      const found = [...o.root.querySelectorAll('label')].find((l) => l.textContent?.trim() === label)!;
      const field = o.root.querySelector<HTMLInputElement>(`[id="${found.htmlFor}"]`)!;
      field.value = value;
      field.dispatchEvent(new Event('input'));
      await o.settle();
    };
    const choose = async (o: Awaited<ReturnType<typeof open>>, label: string): Promise<void> => {
      [...o.root.querySelectorAll<HTMLElement>('.ams-choice')].find((c) => c.querySelector('strong')?.textContent === label)!.click();
      await o.settle();
    };
    const answer = async (o: Awaited<ReturnType<typeof open>>, method: string, url: string, refusal?: string): Promise<unknown> => {
      const call = o.http.expectOne({ method, url });
      if (refusal) call.flush({ type: 'x', title: 'Employee.Refused', status: 409, detail: refusal }, { status: 409, statusText: 'x' });
      else call.flush(null);
      await o.settle();
      return call.request.body;
    };
    const head = (root: HTMLElement): string => [...root.querySelectorAll('[data-testid="drawer-head"] :is(h2, .ams-drawer__meta)')].map((x) => x.textContent!.trim()).join(' / ');
    const file = (root: HTMLElement): HTMLElement => root.querySelector('[data-testid="employee-record"]')!;
    const alert = (root: HTMLElement): string => root.querySelector('[role="alert"]')?.textContent?.trim() ?? '';
    const labels = (root: HTMLElement): (string | undefined)[] => [...root.querySelectorAll('.ams-choice strong')].map((x) => x.textContent!);

    it('takes the place of the file in the same window; «رجوع» and Escape come back to the open tab and its button', async () => {
      const o = await open(HR);
      await o.press('الدخول والأدوار');
      for (const leave of ['رجوع', 'Escape']) {
        await o.press('تعديل البيانات');
        expect(o.root.querySelectorAll('[role="dialog"]')).toHaveLength(1);
        expect(head(o.root)).toBe('تعديل البيانات / منى السيد');
        expect(file(o.root).hidden).toBe(true);
        expect(o.tabs()).toEqual([]);
        expect(o.buttons()).not.toContain('فتح كصفحة');
        if (leave === 'Escape') {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
          await o.settle();
        } else await o.press(leave);
        expect(file(o.root).hidden).toBe(false);
        expect(o.root.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toContain('الدخول والأدوار');
        expect(document.activeElement?.textContent?.trim()).toBe('تعديل البيانات');
      }
      await o.press('تعديل البيانات');
      await o.press('إغلاق');
      expect(TestBed.inject(Router).url).toBe('/employees');
    });

    it('on the page it opens a window over the page, which «إلغاء» closes', async () => {
      const o = await open(HR, { url: '/employees/e1' });
      await o.press('تغيير الحالة');
      expect(o.root.querySelectorAll('[role="dialog"]')).toHaveLength(1);
      expect(head(o.root)).toBe('تغيير الحالة / منى السيد');
      expect(file(o.root).hidden).toBe(false);
      await o.press('إلغاء');
      expect(o.root.querySelector('[role="dialog"]')).toBeNull();
      expect(TestBed.inject(Router).url).toBe('/employees/e1');
    });

    it('saving comes back to the file with the new facts, and the list is read again', async () => {
      const people = { e1: person() };
      const o = await open(HR, { people });
      await o.press('تعديل البيانات');
      await type(o, 'الاسم الأول', ' هند ');
      await type(o, 'الهاتف', '');
      await o.press('حفظ البيانات');
      people.e1 = person({ firstNameAr: 'هند' });
      expect(await answer(o, 'PUT', '/api/employees/e1')).toEqual({
        firstNameAr: 'هند',
        lastNameAr: 'السيد',
        departmentId: 'd1',
        hireDate: '2021-02-01',
        dateOfBirth: '1972-05-21',
        email: 'emp4@example.org',
        phoneNumber: null,
        address: 'سنورس',
        notes: null,
      });
      expect(file(o.root).hidden).toBe(false);
      expect(o.facts()['الاسم']).toBe('هند السيد');
      expect((o.harness.routeDebugElement!.componentInstance as ListHost).reads).toBe(1);
    });

    it('the e-mail says it is what the person signs in with; the refusal of an empty one stays in the step', async () => {
      const o = await open(HR);
      await o.press('تعديل البيانات');
      expect(o.root.querySelector('[data-testid="emp-email"]')?.textContent).toContain('يسجّل به الدخول');
      await type(o, 'البريد الإلكتروني', ' ');
      await o.press('حفظ البيانات');
      const body = await answer(o, 'PUT', '/api/employees/e1', 'يسجّل هذا الموظف الدخول ببريده الإلكتروني، فلا يمكن تركه فارغًا.');
      expect((body as { email: unknown }).email).toBeNull();
      expect(alert(o.root)).toContain('فلا يمكن تركه فارغًا');
      expect(file(o.root).hidden).toBe(true);
      TestBed.resetTestingModule();
      const without = await open(HR, { people: { e1: person({ hasSystemAccess: false }) } });
      await without.press('تعديل البيانات');
      expect(without.root.querySelector('[data-testid="emp-email"]')?.textContent).not.toContain('الدخول');
    });

    it('a required fact left empty, or an unfinished birth date, is said before anything is sent; a birth date can be removed', async () => {
      const o = await open(HR);
      await o.press('تعديل البيانات');
      await type(o, 'اسم العائلة', ' ');
      await o.press('حفظ البيانات');
      expect(alert(o.root)).toContain('أكمل الحقول المطلوبة');
      await type(o, 'اسم العائلة', 'السيد');
      await type(o, 'تاريخ الميلاد', '21/0');
      await o.press('حفظ البيانات');
      expect(alert(o.root)).toContain('أكمل تاريخ الميلاد');
      o.http.expectNone({ method: 'PUT' });
      await type(o, 'تاريخ الميلاد', '');
      await o.press('حفظ البيانات');
      expect(await answer(o, 'PUT', '/api/employees/e1')).toMatchObject({ dateOfBirth: null });
    });

    it('the two numbers have their own step, with a warning, only for who may change them; a used one is refused there', async () => {
      const without = await open(HR.filter((p) => p !== `${E}UpdateIdentity`));
      expect(without.root.querySelector('[data-testid="emp-change-numbers"]')).toBeNull();
      TestBed.resetTestingModule();
      const o = await open(HR);
      o.root.querySelector<HTMLElement>('[data-testid="emp-change-numbers"]')!.click();
      await o.settle();
      expect(head(o.root)).toBe('الرقم الوظيفي والرقم القومي / منى السيد');
      expect(o.text()).toContain('غيّرهما لتصحيح خطأ فقط');
      await type(o, 'الرقم القومي', '٢٨٥٠٧١٥٢٣١٠٠٢٨');
      expect(o.root.querySelector('[data-testid="emp-birth-note"]')?.textContent).toMatch(/يصبح .?15\/07\/1985/);
      await o.press('حفظ الأرقام');
      expect(await answer(o, 'PUT', '/api/employees/e1/identity', 'الرقم القومي مستخدم.')).toEqual({ employeeNumber: 'EMP_0004', nationalId: '28507152310028' });
      expect(alert(o.root)).toBe('الرقم القومي مستخدم.');
      await o.press('حفظ الأرقام');
      await answer(o, 'PUT', '/api/employees/e1/identity');
      expect(file(o.root).hidden).toBe(false);
    });

    it('a birth date written by hand stays, and the step says so', async () => {
      const o = await open(HR, { people: { e1: person({ dateOfBirth: '1970-01-02' }) } });
      o.root.querySelector<HTMLElement>('[data-testid="emp-change-numbers"]')!.click();
      await o.settle();
      await type(o, 'الرقم القومي', '28507152310028');
      expect(o.root.querySelector('[data-testid="emp-birth-note"]')?.textContent).toMatch(/يبقى .?02\/01\/1970/);
      await type(o, 'الرقم القومي', '285');
      expect(o.root.querySelector('[data-testid="emp-birth-note"]')?.textContent).toBe('14 رقمًا');
    });

    it('the status step offers only what can follow, each with its meaning, and nothing after «منتهي الخدمة»', async () => {
      for (const [status, next] of [
        ['Active', ['غير نشط', 'موقوف', 'منتهي الخدمة']],
        ['Inactive', ['نشط', 'منتهي الخدمة']],
        ['Suspended', ['نشط', 'منتهي الخدمة']],
      ] as const) {
        const o = await open(HR, { people: { e1: person({ employmentStatus: status, hasSystemAccess: status === 'Active' }) } });
        await o.press('تغيير الحالة');
        expect(labels(o.root)).toEqual(next);
        expect([...o.root.querySelectorAll('.ams-choice input')].every((r) => (o.root.querySelector(`[id="${r.getAttribute('aria-describedby')}"]`)?.textContent ?? '').length > 10)).toBe(true);
        expect(o.root.querySelectorAll('.ams-choice input:checked')).toHaveLength(0);
        if (status !== 'Active') expect(o.text()).toContain('لا يعود الدخول وحده');
        TestBed.resetTestingModule();
      }
      expect((await open(HR, { people: { e1: person({ employmentStatus: 'Terminated', hasSystemAccess: false }) } })).buttons()).not.toContain('تغيير الحالة');
    });

    it('leaving «نشط» says that sign-in goes off and the roles stay, only for who can sign in', async () => {
      const o = await open(HR);
      await o.press('تغيير الحالة');
      const effect = (): string | undefined => o.root.querySelector('[data-testid="emp-status-effect"]')?.textContent ?? undefined;
      await o.press('حفظ الحالة');
      expect(alert(o.root)).toBe('اختر الحالة الجديدة.');
      expect(effect()).toBeUndefined();
      await choose(o, 'موقوف');
      expect(alert(o.root)).toBe('');
      expect(effect()).toContain('يُلغى دخوله فورًا');
      expect(effect()).toContain('أدواره تبقى محفوظة');
      await o.press('حفظ الحالة');
      expect(await answer(o, 'PUT', '/api/employees/e1/status')).toEqual({ newStatus: 'Suspended', terminationDate: null });
      TestBed.resetTestingModule();
      const without = await open(HR, { people: { e1: person({ hasSystemAccess: false }) } });
      await without.press('تغيير الحالة');
      await choose(without, 'موقوف');
      expect(without.root.querySelector('[data-testid="emp-status-effect"]')).toBeNull();
    });

    it('«منتهي الخدمة» is final, asks for a date not before the hiring, and has a red button; a refusal stays in the step', async () => {
      const o = await open(HR);
      await o.press('تغيير الحالة');
      await choose(o, 'منتهي الخدمة');
      expect(o.text()).toContain('نهائي: لا تتغير حالته بعدها');
      const save = (): HTMLElement => o.root.querySelector<HTMLElement>('[data-testid="emp-step-save"] button')!;
      expect(save().textContent?.trim()).toBe('إنهاء الخدمة');
      expect(save().className).toContain('danger');
      for (const bad of ['12/', '31/01/2021']) {
        await type(o, 'تاريخ انتهاء الخدمة', bad);
        await o.press('إنهاء الخدمة');
        expect(alert(o.root)).toContain('اكتب تاريخ انتهاء الخدمة');
      }
      o.http.expectNone({ method: 'PUT' });
      await type(o, 'تاريخ انتهاء الخدمة', '20/12/2026');
      await o.press('إنهاء الخدمة');
      expect(await answer(o, 'PUT', '/api/employees/e1/status', 'سيؤدي هذا إلى عدم بقاء أي موظف مفعّل يملك صلاحية إسناد الصلاحيات.')).toEqual({ newStatus: 'Terminated', terminationDate: '2026-12-20' });
      expect(alert(o.root)).toContain('عدم بقاء أي موظف');
      expect(file(o.root).hidden).toBe(true);
    });

    it('nothing leaves the step while it saves', async () => {
      const o = await open(HR);
      await o.press('تعديل البيانات');
      await o.press('حفظ البيانات');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await o.press('إغلاق');
      expect(file(o.root).hidden).toBe(true);
      expect(TestBed.inject(Router).url).toBe('/employees?open=e1');
      await answer(o, 'PUT', '/api/employees/e1');
      expect(file(o.root).hidden).toBe(false);
    });

    it('another person opens at their file, not at the step of the last one', async () => {
      const o = await open(HR, { people: { e1: person(), e2: person({ id: 'e2', firstNameAr: 'هند' }) } });
      await o.press('تعديل البيانات');
      await TestBed.inject(Router).navigateByUrl('/employees?open=e2');
      await o.settle();
      expect(file(o.root).hidden).toBe(false);
      expect(head(o.root)).toContain('هند السيد');
    });
  });
});
