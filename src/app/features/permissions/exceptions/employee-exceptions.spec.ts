import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { ToastBus } from '@util/toast-bus';
import type { PermissionCatalogEntry, PermissionSource } from '../models/permission.model';
import { EmployeeExceptions } from './employee-exceptions';
import { ExceptionForm } from './exception-form';

const entry = (permission: string, labelAr: string, over: Partial<PermissionCatalogEntry> = {}): PermissionCatalogEntry => {
  const [module, entity, action] = permission.split('.');
  return { permission, module, entity, action, labelAr, isDangerous: false, impliedBy: null, ...over };
};
/** Alphabetical, as the API sends it. */
const CATALOG = [
  entry('Finance.Funds.Manage', 'إدارة الصناديق', { impliedBy: 'Finance.Funds.View' }),
  entry('Finance.Funds.View', 'عرض الصناديق'),
  entry('Finance.Transactions.Reverse', 'عكس حركة', { isDangerous: true }),
  entry('HR.Employees.View', 'عرض الموظفين'),
  entry('Inventory.Beneficiaries.View', 'عرض الأسر'),
  entry('Inventory.Stock.View', 'عرض الأرصدة'),
];
const ALL = CATALOG.map((c) => c.permission);

type Over = Partial<PermissionSource>;
const source = (permission: string, over: Over = {}): PermissionSource => ({
  permission,
  isGranted: false,
  overrideState: 'Inherited',
  grantingRoles: [],
  grantingRoleNamesAr: [],
  expiresAt: null,
  isLapsed: false,
  reason: null,
  madeByNameAr: null,
  ...over,
});
/** The rest of the catalog is not held and has no exception. In an order of its own, as the API sends it. */
const map = (over: Record<string, Over>): PermissionSource[] => [...ALL].reverse().map((p) => source(p, over[p]));
const role: Over = { isGranted: true, grantingRoles: ['Accountant'] };
const given = (over: Over = {}): Over => ({ isGranted: true, overrideState: 'Granted', reason: 'تغطية إجازة', madeByNameAr: 'سارة محمود', ...over });
const denied = (over: Over = {}): Over => ({ overrideState: 'Denied', reason: 'بطلب المدير', madeByNameAr: 'منى السيد', ...over });

const ADMIN = [...ALL, 'HR.Employees.AssignPermissions', 'Identity.Roles.AssignPermissions'];

async function open(over: Record<string, Over>, { held = ADMIN, me = 'me', readOnly = false } = {}) {
  const people: Record<string, PermissionSource[]> = { e1: map(over), e2: map({}) };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
      { provide: PermissionService, useValue: { employeeId: signal(me), has: (p: string) => held.includes(p) } },
    ],
  });
  const toast = vi.spyOn(TestBed.inject(ToastBus), 'show');
  const fixture = TestBed.createComponent(EmployeeExceptions);
  fixture.componentRef.setInput('employee', 'e1');
  fixture.componentRef.setInput('readOnly', readOnly);
  fixture.componentRef.setInput('personName', 'هند علي');
  const root = fixture.nativeElement as HTMLElement;
  document.body.append(root);
  const http = TestBed.inject(HttpTestingController);
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
      for (const r of http.match((q) => q.method === 'GET')) {
        if (r.cancelled) continue;
        const id = /^\/api\/employees\/([^/]+)\/permissions\/map$/.exec(r.request.url)?.[1];
        if (id) r.flush({ employeeId: id, permissions: people[id] });
        else if (r.request.url === '/api/permissions/catalog') r.flush(CATALOG);
        else throw new Error(`an unexpected read: ${r.request.url}`);
      }
    }
    fixture.detectChanges();
  };
  await settle();
  /** What is read: the pieces of text with a space between them. */
  const words = (n: Node): string[] => (n.nodeType === Node.TEXT_NODE ? [n.textContent ?? ''] : [...n.childNodes].flatMap(words));
  const clean = (e: Element | null | undefined): string => (e ? words(e) : []).join(' ').replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  const nameOf = (b: Element): string => b.getAttribute('aria-label') ?? clean(b);
  const buttons = (): string[] => [...root.querySelectorAll('button')].map(nameOf);
  const press = async (name: string): Promise<void> => {
    const found = [...root.querySelectorAll<HTMLElement>('button')].filter((b) => nameOf(b) === name).at(-1);
    if (!found) throw new Error(`no button «${name}» among ${buttons().join(' | ')}`);
    found.click();
    await settle();
  };
  const rows = (): string[] => [...root.querySelectorAll('[data-testid="exception"]')].map(clean);
  return { fixture, http, root, people, toast, settle, press, buttons, rows, clean, text: () => clean(root), dialog: () => root.querySelector<HTMLElement>('[role="dialog"]') };
}

describe('«الصلاحيات الخاصة»', () => {
  beforeEach(() => {
    window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
  });

  it('lists only what was given to or denied this person: the module, the reason, who made it and the last day', async () => {
    const { rows } = await open({
      'HR.Employees.View': role,
      'Finance.Funds.View': given({ expiresAt: '2099-12-30T21:59:59Z' }),
      'Inventory.Beneficiaries.View': denied(),
    });
    expect(rows()).toHaveLength(2);
    expect(rows()[0]).toMatch(/^عرض الصناديق ممنوحة الحسابات · تغطية إجازة وضعه سارة محمود · ينتهي 30\/12\/2099/);
    expect(rows()[1]).toMatch(/^عرض الأسر ممنوعة الأسر والكفالات · بطلب المدير وضعه منى السيد · بلا نهاية/);
  });

  it('one that has ended says so, and comes last', async () => {
    const { rows } = await open({
      'Finance.Funds.View': given({ isGranted: false, isLapsed: true, expiresAt: '2026-12-20T21:59:59Z' }),
      'Inventory.Stock.View': given(),
    });
    expect(rows()[0]).toContain('عرض الأرصدة ممنوحة');
    expect(rows()[1]).toContain('عرض الصناديق كانت ممنوحة');
    expect(rows()[1]).toContain('انتهى 20/12/2026');
  });

  it('with no exception it says that the person has what is in their roles', async () => {
    const { rows, text, buttons } = await open({ 'HR.Employees.View': role });
    expect(rows()).toEqual([]);
    expect(text()).toContain('لا استثناءات: يستطيع ما في أدواره فقط.');
    expect(buttons()).toEqual(['استثناء جديد']);
  });

  it("no button on one's own file or on a more-privileged person's; the exceptions still show", async () => {
    for (const who of [{ me: 'e1' }, { readOnly: true }]) {
      const { rows, buttons } = await open({ 'Finance.Funds.View': given() }, who);
      expect(rows()).toHaveLength(1);
      expect(buttons()).toEqual([]);
      TestBed.resetTestingModule();
      document.body.innerHTML = '';
    }
  });

  it("a failed read shows the server's sentence, and neither «لا استثناءات» nor a button", async () => {
    const { http, fixture, root, text, buttons } = await open({});
    fixture.componentRef.setInput('employee', 'e3');
    fixture.detectChanges();
    http
      .expectOne('/api/employees/e3/permissions/map')
      .flush({ type: 'x', title: 'X.Down', status: 500, detail: 'الخدمة متوقفة الآن.' }, { status: 500, statusText: 'x' });
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('الخدمة متوقفة الآن.');
    expect(text()).not.toContain('لا استثناءات');
    expect(buttons()).not.toContain('استثناء جديد');
  });

  describe('«إلغاء الاستثناء»', () => {
    const CANCEL = 'إلغاء الاستثناء: عرض الصناديق';
    const url = '/api/employees/e1/permissions/Finance.Funds.View';

    it('asks first; «رجوع» changes nothing, and confirming cancels it and reads the list again', async () => {
      const o = await open({ 'Finance.Funds.View': given() });
      await o.press(CANCEL);
      expect(o.clean(o.dialog())).toContain('«عرض الصناديق» كانت ممنوحة.');
      await o.press('رجوع');
      expect(o.dialog()).toBeNull();
      o.http.expectNone({ method: 'DELETE' });
      await o.press(CANCEL);
      o.people['e1'] = map({});
      await o.press('إلغاء الاستثناء');
      o.http.expectOne({ method: 'DELETE', url }).flush(null);
      await o.settle();
      expect(o.dialog()).toBeNull();
      expect(o.rows()).toEqual([]);
      expect(o.toast).toHaveBeenCalledWith(expect.stringContaining('أُلغي الاستثناء'), 'success');
    });

    it.each<[string, Record<string, Over>, string]>([
      ['given, and not in the roles', { 'Finance.Funds.View': given() }, 'بعد الإلغاء لا يستطيعها: ليست في أدواره.'],
      ['given, and in the roles too', { 'Finance.Funds.View': given({ grantingRoles: ['Accountant'] }) }, 'بعد الإلغاء يستطيعها من أدواره.'],
      ['denied, and in the roles', { 'Finance.Funds.View': denied({ grantingRoles: ['Accountant'] }) }, 'بعد الإلغاء يستطيعها من أدواره.'],
      ['denied, and not in the roles', { 'Finance.Funds.View': denied() }, 'بعد الإلغاء لا يستطيعها: ليست في أدواره.'],
      ['given, and brought along by another one', { 'Finance.Funds.View': given(), 'Finance.Funds.Manage': given() }, 'بعد الإلغاء تبقى عنده: تأتي مع «إدارة الصناديق».'],
      ['ended', { 'Finance.Funds.View': given({ isGranted: false, isLapsed: true, expiresAt: '2026-12-20T21:59:59Z' }) }, 'انتهى هذا الاستثناء، فلا يتغير شيء بإلغائه.'],
    ])('says what the person can do after it: %s', async (_, over, after) => {
      const o = await open(over);
      await o.press(CANCEL);
      expect(o.clean(o.dialog())).toContain(after);
    });

    it('one that needs a denied permission stays out of reach after its own denial is cancelled', async () => {
      const o = await open({ 'Finance.Funds.View': denied({ grantingRoles: ['Accountant'] }), 'Finance.Funds.Manage': denied({ grantingRoles: ['Accountant'] }) });
      await o.press('إلغاء الاستثناء: إدارة الصناديق');
      expect(o.clean(o.dialog())).toContain('بعد الإلغاء لا يستطيعها: «عرض الصناديق» ممنوعة عنه.');
    });

    it("a refusal shows the server's sentence and the question stays", async () => {
      const o = await open({ 'Finance.Funds.View': given() });
      await o.press(CANCEL);
      await o.press('إلغاء الاستثناء');
      o.http.expectOne({ method: 'DELETE', url }).flush({ type: 'x', title: 'X.Refused', status: 409, detail: 'لا يمكن ذلك الآن.' }, { status: 409, statusText: 'x' });
      await o.settle();
      expect(o.dialog()!.querySelector('[role="alert"]')?.textContent).toContain('لا يمكن ذلك الآن.');
      expect(o.rows()).toHaveLength(1);
      await o.press('رجوع');
      await o.press(CANCEL);
      expect(o.dialog()!.querySelector('[role="alert"]')).toBeNull();
    });

    it('who may not give back what a denial took away has no button for it, and reads why', async () => {
      const held = ['HR.Employees.AssignPermissions', 'Finance.Funds.View', 'Inventory.Stock.View'];
      const o = await open({ 'Finance.Funds.View': denied(), 'Inventory.Stock.View': denied() }, { held });
      expect(o.buttons()).toEqual(['إلغاء الاستثناء: عرض الأرصدة', 'استثناء جديد']);
      expect(o.rows()[0]).toContain('إلغاء هذا المنع لمن يملك الصلاحية نفسها وما يعتمد عليها');
    });
  });

  describe('«استثناء جديد»', () => {
    type Page = Awaited<ReturnType<typeof open>>;
    const openNew = async (...args: Parameters<typeof open>): Promise<Page> => {
      const o = await open(...args);
      await o.press('استثناء جديد');
      return o;
    };
    const boxes = (o: Page): HTMLInputElement[] => [...o.dialog()!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    const lineOf = (o: Page, box: Element): string => o.clean(box.closest('label'));
    /** The permissions that can be chosen, by their whole line. */
    const offered = (o: Page): string[] => boxes(o).map((b) => lineOf(o, b));
    const boxOf = (o: Page, label: string): HTMLInputElement => boxes(o).find((b) => lineOf(o, b).startsWith(label))!;
    const tick = async (o: Page, label: string): Promise<void> => {
      boxOf(o, label).click();
      await o.settle();
    };
    const fieldOf = (o: Page, label: string): HTMLInputElement => {
      const found = [...o.dialog()!.querySelectorAll('label')].find((l) => o.clean(l) === label);
      if (!found) throw new Error(`no field «${label}»`);
      return o.dialog()!.querySelector<HTMLInputElement>(`[id="${found.htmlFor}"]`)!;
    };
    const fill = async (o: Page, label: string, value: string): Promise<void> => {
      const field = fieldOf(o, label);
      field.value = value;
      field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'input'));
      await o.settle();
    };
    const pickOption = (o: Page, label: string, option: string): Promise<void> =>
      fill(o, label, [...fieldOf(o, label).querySelectorAll('option')].find((x) => x.textContent!.trim() === option)!.value);
    const saveWith = async (o: Page, button: string, refusal?: string): Promise<unknown> => {
      await o.press(button);
      const call = o.http.expectOne({ method: 'POST', url: '/api/employees/e1/permissions/batch' });
      if (refusal) call.flush({ type: 'x', title: 'X.Refused', status: 409, detail: refusal }, { status: 409, statusText: 'x' });
      else call.flush(null);
      await o.settle();
      return call.request.body;
    };
    const said = (o: Page): string[] => [...o.dialog()!.querySelectorAll('[role="alert"], [data-field-error]')].map(o.clean);

    it('is a window at the side with the name of the person, and says when a change reaches someone who is signed in', async () => {
      const o = await openNew({});
      expect(o.dialog()!.dataset['testid']).toBe('drawer-window');
      expect(o.clean(o.dialog())).toContain('استثناء جديد');
      expect(o.clean(o.dialog())).toContain('هند علي');
      expect(o.clean(o.dialog())).toContain('خلال ربع ساعة على الأكثر');
    });

    it('fills the screen of a phone, with the main button in its foot', async () => {
      vi.stubGlobal('innerWidth', 390);
      try {
        const o = await openNew({});
        expect(o.dialog()!.style.getPropertyValue('--win-h')).toBe('100dvh');
        expect(o.dialog()!.querySelector('[role="separator"]')).toBeNull();
        expect(o.clean(o.dialog()!.querySelector('.ams-drawer__foot button'))).toBe('منح');
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('giving offers only what the person lacks, and denying only what they have', async () => {
      const o = await openNew({ 'HR.Employees.View': role, 'Inventory.Stock.View': given(), 'Finance.Transactions.Reverse': denied({ isLapsed: true }) });
      const names = (): string[] => offered(o).map((l) => ['إدارة الصناديق', 'عرض الصناديق', 'عكس حركة', 'عرض الموظفين', 'عرض الأسر', 'عرض الأرصدة'].find((n) => l.startsWith(n))!);
      expect(names()).toEqual(['إدارة الصناديق', 'عرض الصناديق', 'عكس حركة', 'عرض الأسر']);
      await tick(o, 'عرض الأسر');
      await o.press('منع صلاحية عنده');
      expect(names()).toEqual(['عرض الموظفين', 'عرض الأرصدة']);
      expect(boxes(o).some((b) => b.checked)).toBe(false);
    });

    it('marks the sensitive ones «حساسة», and names the module of each', async () => {
      const o = await openNew({});
      expect(offered(o).filter((l) => l.includes('حساسة'))).toEqual(['عكس حركة الحسابات · الحركات حساسة']);
      expect(offered(o)).toContain('عرض الأسر الأسر والكفالات · المستفيدون');
    });

    it('is searched as people write, and filtered by module; what was chosen stays chosen', async () => {
      const o = await openNew({});
      await tick(o, 'عرض الأسر');
      await fill(o, 'ابحث عن الصلاحية', 'ادارة');
      expect(offered(o)).toEqual(['إدارة الصناديق الحسابات · الصناديق']);
      await fill(o, 'ابحث عن الصلاحية', '');
      await pickOption(o, 'الوحدة', 'المخزون');
      expect(offered(o)).toEqual(['عرض الأرصدة المخزون · الأرصدة']);
      await tick(o, 'عرض الأرصدة');
      expect(o.clean(o.dialog())).toContain('اخترت صلاحيتين: عرض الأسر، عرض الأرصدة');
      await fill(o, 'ابحث عن الصلاحية', 'مطبخ');
      expect(offered(o)).toEqual([]);
      expect(o.clean(o.dialog())).toContain('لا صلاحية بهذا الاسم هنا.');
    });

    it('several are given with one reason and one last day, which is a full day in Cairo; the list is read again', async () => {
      const o = await openNew({});
      await tick(o, 'عرض الأسر');
      await tick(o, 'عكس حركة');
      await fill(o, 'السبب', ' تغطية إجازة المدير ');
      await pickOption(o, 'المدة', 'حتى يوم محدد');
      await fill(o, 'آخر يوم', '15/01/2099');
      o.people['e1'] = map({ 'Inventory.Beneficiaries.View': given({ reason: 'تغطية إجازة المدير' }) });
      const body = (await saveWith(o, 'منح')) as { reason: string; items: { permission: string; state: string; expiresAt: string }[] };
      expect(body.reason).toBe('تغطية إجازة المدير');
      expect(body.items.map((i) => [i.permission, i.state])).toEqual([
        ['Finance.Transactions.Reverse', 'Granted'],
        ['Inventory.Beneficiaries.View', 'Granted'],
      ]);
      // 23:59:59 in Cairo, two hours ahead in January.
      expect(body.items.map((i) => Date.parse(i.expiresAt))).toEqual([Date.UTC(2099, 0, 15, 21, 59, 59), Date.UTC(2099, 0, 15, 21, 59, 59)]);
      expect(o.dialog()).toBeNull();
      expect(o.toast).toHaveBeenCalledWith(expect.stringContaining('حُفظ الاستثناء'), 'success');
      expect(o.rows()).toHaveLength(1);
      expect(o.rows()[0]).toContain('تغطية إجازة المدير');
    });

    it('denying one with no end sends no last day', async () => {
      const o = await openNew({ 'HR.Employees.View': role });
      await o.press('منع صلاحية عنده');
      await tick(o, 'عرض الموظفين');
      await fill(o, 'السبب', 'بطلب المدير');
      expect(o.dialog()!.querySelector('[data-testid="dialog-save"] button')!.className).toContain('danger');
      expect(await saveWith(o, 'منع')).toEqual({ reason: 'بطلب المدير', items: [{ permission: 'HR.Employees.View', state: 'Denied', expiresAt: null }] });
    });

    it('says what is missing before anything is sent: a permission, the reason, a last day from today on', async () => {
      const o = await openNew({});
      await o.press('منح');
      expect(said(o)).toEqual(['اكتب السبب.', 'اختر صلاحية واحدة على الأقل.']);
      await tick(o, 'عرض الأسر');
      await fill(o, 'السبب', '   ');
      await pickOption(o, 'المدة', 'حتى يوم محدد');
      await fill(o, 'آخر يوم', '01/01/2020');
      await o.press('منح');
      expect(said(o)).toEqual(['اكتب السبب.', 'اكتب آخر يوم: اليوم أو بعده.']);
      o.http.expectNone({ method: 'POST' });
      expect(fieldOf(o, 'السبب').getAttribute('maxlength')).toBe('500');
    });

    it('a save that is refused brings the first thing that is wrong into sight, from anywhere in the list', async () => {
      const shown: string[] = [];
      const { scrollIntoView } = HTMLElement.prototype;
      const o = await openNew({});
      HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
        shown.push(o.clean(this));
      };
      try {
        await o.press('منح');
        expect(shown.at(-1)).toContain('اكتب السبب.');
        await fill(o, 'السبب', 'سبب');
        await o.press('منح');
        expect(shown.at(-1)).toBe('اختر صلاحية واحدة على الأقل.');
        await tick(o, 'عرض الأسر');
        await saveWith(o, 'منح', 'رفض الخادم.');
        expect(shown.at(-1)).toBe('رفض الخادم.');
      } finally {
        HTMLElement.prototype.scrollIntoView = scrollIntoView;
      }
    });

    it('what is wrong with the permissions stands under their list: that none was chosen, and a refusal of the server', async () => {
      const o = await openNew({});
      /** The parts of the form a person passes, down to the sentence. */
      const under = (sentence: string): boolean => {
        const alert = [...o.dialog()!.querySelectorAll('[role="alert"]')].find((e) => o.clean(e) === sentence)!;
        const list = boxes(o).at(-1)!;
        return !!(list.compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_FOLLOWING) && list.closest('fieldset') === alert.closest('fieldset');
      };
      await fill(o, 'السبب', 'سبب');
      await o.press('منح');
      expect(under('اختر صلاحية واحدة على الأقل.')).toBe(true);
      await tick(o, 'عرض الأسر');
      expect(said(o)).toEqual([]);
      await saveWith(o, 'منح', 'رفض الخادم.');
      expect(under('رفض الخادم.')).toBe(true);
    });

    it("a refusal shows the server's sentence and keeps what was typed", async () => {
      const o = await openNew({});
      await tick(o, 'عرض الأسر');
      await fill(o, 'السبب', 'سبب');
      await saveWith(o, 'منح', 'سيؤدي هذا إلى عدم بقاء أي موظف مفعّل.');
      expect(said(o)).toEqual(['سيؤدي هذا إلى عدم بقاء أي موظف مفعّل.']);
      expect(boxOf(o, 'عرض الأسر').checked).toBe(true);
      expect(fieldOf(o, 'السبب').value).toBe('سبب');
    });

    it('a refusal that comes after the window went with its person breaks nothing', async () => {
      const o = await openNew({});
      const form = o.fixture.debugElement.query(By.directive(ExceptionForm)).componentInstance as ExceptionForm;
      await tick(o, 'عرض الأسر');
      await fill(o, 'السبب', 'سبب');
      const saving = form.submit();
      o.fixture.componentRef.setInput('employee', 'e2');
      await o.settle();
      expect(o.dialog()).toBeNull();
      o.http.expectOne({ method: 'POST' }).flush({ title: 'X.Refused', status: 409, detail: 'رفض الخادم.' }, { status: 409, statusText: 'x' });
      await expect(saving).resolves.toBeUndefined();
    });

    it('one that needs a denied permission can be given only together with it, and says so', async () => {
      const o = await openNew({ 'Finance.Funds.View': denied() });
      expect(boxOf(o, 'إدارة الصناديق').disabled).toBe(true);
      expect(lineOf(o, boxOf(o, 'إدارة الصناديق'))).toContain('لا تعمل ما دامت «عرض الصناديق» ممنوعة عنه');
      await tick(o, 'عرض الصناديق');
      await tick(o, 'إدارة الصناديق');
      expect(boxOf(o, 'إدارة الصناديق').checked).toBe(true);
      await tick(o, 'عرض الصناديق');
      expect(o.clean(o.dialog())).toContain('لم تختر شيئًا بعد');
    });

    it('who may not give what they lack is offered only what they hold, and is told who gives the rest', async () => {
      const held = ['HR.Employees.AssignPermissions', 'HR.Employees.View', 'Finance.Funds.View'];
      const o = await openNew({ 'Finance.Funds.View': denied() }, { held });
      // «عرض الصناديق» is denied, and lifting that would also give «إدارة الصناديق» back, which the reader does not hold.
      expect(offered(o)).toEqual(['عرض الموظفين الموارد البشرية · الموظفون']);
      expect(o.clean(o.dialog())).toContain('بقية الصلاحيات يمنحها مدير النظام');
      TestBed.resetTestingModule();
      document.body.innerHTML = '';
      expect((await openNew({})).text()).not.toContain('مدير النظام');
    });

    it('asks before it drops what was typed, and closes with the person', async () => {
      const o = await openNew({});
      await tick(o, 'عرض الأسر');
      await o.press('إلغاء');
      expect(o.clean(o.dialog())).toContain('تجاهل التغييرات؟');
      o.fixture.componentRef.setInput('employee', 'e2');
      await o.settle();
      expect(o.dialog()).toBeNull();
    });
  });
});
