import { Component, type Type } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router, withRouterConfig } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { leaveGuard } from '@core/router/leave-guard';
import { AuditLogPage } from '@features/identity/audit-log/audit-log-page';
import { PasswordPolicyPage } from '@features/identity/password-policy/password-policy-page';
import { LetterheadSettingsPage } from '@features/organization/letterhead-settings-page';
import { ModuleSettingsPage } from '@features/settings/module-settings-page';
import { HubPage } from '@layout/hub/hub-page';

@Component({ template: '' })
class Blank {}

const SCREENS: Readonly<Record<string, Type<unknown>>> = { letterhead: LetterheadSettingsPage, 'password-policy': PasswordPolicyPage, audit: AuditLogPage, modules: ModuleSettingsPage };
/** As `app.pages.ts` has it (`app.pages.spec.ts` checks that one), without the other modules' chunks. */
const ROUTES = [
  {
    path: 'settings',
    component: HubPage,
    canDeactivate: [leaveGuard],
    runGuardsAndResolvers: 'paramsOrQueryParamsChange' as const,
    data: { pageId: 'settings', loaders: Object.fromEntries(Object.entries(SCREENS).map(([id, c]) => [id, () => Promise.resolve(c)])) },
  },
  { path: '**', component: Blank },
];

/** «الإعدادات» as a person uses it: the real sections on the page, and only the server answered here. */
const LETTERHEAD = {
  nameAr: 'جمعية رواد',
  nameLatin: 'Rowad',
  ministryAr: 'وزارة التضامن الاجتماعي',
  ministryLatin: null,
  registrationNo: '2157',
  registrationYear: '2014',
  address: null,
  phone: '0861234567',
  isSaved: true,
  updatedAtUtc: null,
  signInLine1: 'سطر محفوظ',
  signInLine2: null,
};
const POLICY = {
  minLength: 8,
  requireUppercase: true,
  requireLowercase: true,
  requireDigit: true,
  requireSymbol: false,
  maxAgeDays: 0,
  historyCount: 3,
  modifiedAt: null,
  modifiedByNameAr: null,
};
const LETTERHEAD_URL = '/api/organization/letterhead';
const SIGN_IN_TEXT_URL = '/api/organization/sign-in-text';
const POLICY_URL = '/api/settings/password-policy';

describe('«الإعدادات»', () => {
  let held: Set<string>;
  let harness: RouterTestingHarness;
  let fixture: ComponentFixture<unknown>;
  let http: HttpTestingController;

  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const text = (el: Element | null | undefined): string => (el?.textContent ?? '').replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  const all = (selector: string): HTMLElement[] => [...root().querySelectorAll<HTMLElement>(selector)];
  const url = (): string => TestBed.inject(Router).url;
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    }
  };
  /** The section's screen is its own chunk: wait until `selector` is on the page. */
  const shown = async (selector: string): Promise<HTMLElement> => {
    await vi.waitFor(async () => {
      await settle();
      if (!root().querySelector(selector)) throw new Error(`no ${selector}`);
    }, 8000);
    return root().querySelector<HTMLElement>(selector)!;
  };
  const answer = async (path: string, body: object): Promise<void> => {
    await vi.waitFor(async () => {
      await settle();
      const asked = http.match((r) => r.method === 'GET' && r.url === path);
      if (!asked.length) throw new Error(`${path} was not asked for`);
      asked.forEach((r) => r.flush(body));
    }, 8000);
    await settle();
  };
  const open = async (path: string): Promise<void> => {
    await harness.navigateByUrl(path);
    fixture = harness.fixture;
    await settle();
  };
  const button = (label: string): HTMLButtonElement => {
    const found = all('button').find((b) => text(b) === label);
    if (!found) throw new Error(`no button «${label}» in: ${all('button').map((b) => text(b)).join(' | ')}`);
    return found as HTMLButtonElement;
  };
  const press = async (label: string): Promise<void> => {
    button(label).click();
    await settle();
  };
  const input = (label: string): HTMLInputElement => {
    const found = all('label').find((l) => text(l) === label);
    if (!found) throw new Error(`no field «${label}»`);
    return root().querySelector<HTMLInputElement>(`#${found.getAttribute('for')}`)!;
  };
  const type = async (label: string, value: string): Promise<void> => {
    const el = input(label);
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
  };
  const sections = (): string[] => all('[data-testid="section-list"] [data-section]').map(text);
  const current = (): string => text(root().querySelector('[data-testid="section-list"] [aria-current="page"]'));

  beforeEach(async () => {
    // ams-table switches to cards on a narrow viewport; jsdom has no matchMedia.
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    held = new Set(['Settings.View', 'Settings.Update', 'Identity.Audit.View']);
    TestBed.configureTestingModule({
      providers: [
        provideRouter(ROUTES, withRouterConfig({ canceledNavigationResolution: 'computed' })),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: (p: string) => held.has(p), hasAny: (p: readonly string[]) => p.some((x) => held.has(x)) } },
      ],
    });
    harness = await RouterTestingHarness.create();
    fixture = harness.fixture;
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => TestBed.resetTestingModule());

  describe('the sections', () => {
    it('are listed at the side, and a link opens the section it names', async () => {
      await open('/settings?s=audit');
      expect(sections()).toEqual(['بيانات الجمعية', 'كلمة المرور', 'سجل التغييرات', 'إعدادات الوحدات']);
      expect(current()).toBe('سجل التغييرات');
    });

    it('picking one puts it in the address', async () => {
      await open('/settings');
      expect(current()).toBe('بيانات الجمعية');
      await press('كلمة المرور');
      expect(url()).toBe('/settings?s=password-policy');
      expect(current()).toBe('كلمة المرور');
    });

    it('stay a list on a phone: no picker takes their place', async () => {
      await open('/settings');
      expect(root().querySelector('[data-testid="side-select"]')).toBeNull();
    });
  });

  describe('«بيانات الجمعية»', () => {
    const preview = (): string => text(root().querySelector('[data-testid="letterhead-preview"]'));
    const refuse = (detail: string): void =>
      http.expectOne({ method: 'PUT', url: LETTERHEAD_URL }).flush({ title: 'Validation.General', status: 400, detail: 'x', errors: { RegistrationYear: [detail] } }, { status: 400, statusText: 'Bad Request' });

    beforeEach(async () => {
      await open('/settings?s=letterhead');
      await answer(LETTERHEAD_URL, LETTERHEAD);
      await shown('[data-testid="letterhead-preview"]');
    });

    it('shows no logo and no way to change it', () => {
      expect(root().querySelector('.hub__panel img')).toBeNull();
      expect(root().querySelector('input[type="file"]')).toBeNull();
      expect(all('.hub__panel h2').map(text)).toEqual(['شكل الترويسة', 'البيانات', 'نص صفحة الدخول']);
    });

    it('the header drawn on the page follows what is typed', async () => {
      await type('اسم الجمعية', 'جمعية الأمل');
      expect(preview()).toContain('جمعية الأمل');
      expect(preview()).not.toContain('جمعية رواد');
      await type('الهاتف', '0100');
      expect(text(root().querySelector('[data-testid="letterhead-contact"]'))).toBe('0100');
    });

    it('each card saves by its own button, and says so', async () => {
      expect(all('[data-testid="settings-save"]').map(text)).toEqual(['حفظ البيانات', 'حفظ النص']);
      await type('العنوان', 'المنيا');
      await press('حفظ البيانات');
      const put = http.expectOne({ method: 'PUT', url: LETTERHEAD_URL });
      expect(put.request.body).toMatchObject({ nameAr: 'جمعية رواد', address: 'المنيا', phone: '0861234567', ministryLatin: null });
      put.flush(null);
      await answer(LETTERHEAD_URL, { ...LETTERHEAD, address: 'المنيا' });
      expect(text(root().querySelector('[data-testid="settings-saved"]'))).toBe('تم الحفظ');
      expect(input('العنوان').value).toBe('المنيا');
    });

    it('a refused save shows the server message and keeps what was typed', async () => {
      await type('سنة الإشهار', '20');
      await press('حفظ البيانات');
      refuse('سنة الإشهار من أربعة أرقام.');
      await settle();
      expect(text(root().querySelector('.hub__panel [role="alert"]'))).toBe('سنة الإشهار من أربعة أرقام.');
      expect(input('سنة الإشهار').value).toBe('20');
    });

    it('does not send an empty name', async () => {
      await type('اسم الجمعية', ' ');
      await press('حفظ البيانات');
      http.expectNone({ method: 'PUT', url: LETTERHEAD_URL });
      expect(root().textContent).toContain('اسم الجمعية مطلوب.');
    });

    it('another section asks first when something is not saved; staying keeps it, leaving goes on', async () => {
      await type('الهاتف', '0100');
      await press('كلمة المرور');
      expect(url()).toBe('/settings?s=letterhead');
      expect(text(root().querySelector('[role="dialog"] h2'))).toBe('تغييرات لم تُحفظ');
      await press('متابعة التعديل');
      expect(url()).toBe('/settings?s=letterhead');
      expect(input('الهاتف').value).toBe('0100');

      await press('كلمة المرور');
      await press('تجاهل التغييرات');
      expect(url()).toBe('/settings?s=password-policy');
    });

    it('another page asks too, and nothing is asked when nothing was changed', async () => {
      await type('الهاتف', '0100');
      void TestBed.inject(Router).navigateByUrl('/home');
      await settle();
      expect(root().querySelector('[role="dialog"]')).not.toBeNull();
      await press('متابعة التعديل');
      await type('الهاتف', LETTERHEAD.phone);
      await press('سجل التغييرات');
      expect(url()).toBe('/settings?s=audit');
    });
  });

  describe('«نص صفحة الدخول»', () => {
    const LINES = ['السطر الأول', 'السطر الثاني'] as const;
    const card = (): HTMLElement => root().querySelector<HTMLElement>('[data-testid="sign-in-text"]')!;
    const said = (): string => text(card().querySelector('[role="alert"]'));

    beforeEach(async () => {
      await open('/settings?s=letterhead');
      await answer(LETTERHEAD_URL, LETTERHEAD);
      await shown('[data-testid="sign-in-text"]');
    });

    it('holds the saved lines, and saves both by its own button', async () => {
      expect(LINES.map((l) => input(l).value)).toEqual(['سطر محفوظ', '']);
      await type('السطر الثاني', ' نخدم ألف أسرة. ');
      await press('حفظ النص');
      const put = http.expectOne({ method: 'PUT', url: SIGN_IN_TEXT_URL });
      expect(put.request.body).toEqual({ line1: 'سطر محفوظ', line2: 'نخدم ألف أسرة.' });
      put.flush(null);
      await answer(LETTERHEAD_URL, { ...LETTERHEAD, signInLine2: 'نخدم ألف أسرة.' });
      expect(text(card().querySelector('[data-testid="settings-saved"]'))).toBe('تم الحفظ');
      expect(LINES.map((l) => input(l).value)).toEqual(['سطر محفوظ', 'نخدم ألف أسرة.']);
    });

    it('a line that is emptied is cleared', async () => {
      await type('السطر الأول', ' ');
      await press('حفظ النص');
      expect(http.expectOne({ method: 'PUT', url: SIGN_IN_TEXT_URL }).request.body).toEqual({ line1: null, line2: null });
    });

    it('leaves what is typed in the other card alone, and the other way round', async () => {
      await type('الهاتف', '0100');
      await type('السطر الأول', 'جديد');
      await press('حفظ النص');
      http.expectOne({ method: 'PUT', url: SIGN_IN_TEXT_URL }).flush(null);
      await answer(LETTERHEAD_URL, { ...LETTERHEAD, signInLine1: 'جديد' });
      expect(input('الهاتف').value).toBe('0100');
      await type('السطر الثاني', 'لم يُحفظ');
      await press('حفظ البيانات');
      const put = http.expectOne({ method: 'PUT', url: LETTERHEAD_URL });
      expect(Object.keys(put.request.body as object)).not.toContain('signInLine1');
      put.flush(null);
      await answer(LETTERHEAD_URL, { ...LETTERHEAD, phone: '0100', signInLine1: 'جديد' });
      expect(LINES.map((l) => input(l).value)).toEqual(['جديد', 'لم يُحفظ']);
    });

    it('a line over 150 characters is said with its field, not sent', async () => {
      await type('السطر الثاني', 'س'.repeat(151));
      await press('حفظ النص');
      http.expectNone({ method: 'PUT', url: SIGN_IN_TEXT_URL });
      expect(text(card())).toContain('السطر 150 حرفًا على الأكثر.');
      await type('السطر الثاني', 'س'.repeat(150));
      await press('حفظ النص');
      http.expectOne({ method: 'PUT', url: SIGN_IN_TEXT_URL });
    });

    it('a refused save shows the server message in this card and keeps what was typed', async () => {
      await type('السطر الأول', 'جديد');
      await press('حفظ النص');
      http.expectOne({ method: 'PUT', url: SIGN_IN_TEXT_URL }).flush({ title: 'Domain.ValueInvalid', status: 400, detail: 'قيمة غير مقبولة.' }, { status: 400, statusText: 'Bad Request' });
      await settle();
      expect(said()).toBe('قيمة غير مقبولة.');
      expect(all('.hub__panel [role="alert"]').length).toBe(1);
      expect(input('السطر الأول').value).toBe('جديد');
    });

    it('asks before leaving a line that is not saved', async () => {
      await type('السطر الأول', 'جديد');
      await press('كلمة المرور');
      expect(url()).toBe('/settings?s=letterhead');
      await press('تجاهل التغييرات');
      expect(url()).toBe('/settings?s=password-policy');
    });
  });

  it('a reader of «بيانات الجمعية» has no save button and cannot type', async () => {
    held.delete('Settings.Update');
    await open('/settings?s=letterhead');
    await answer(LETTERHEAD_URL, LETTERHEAD);
    await shown('[data-testid="letterhead-preview"]');
    expect(root().querySelector('[data-testid="settings-save"]')).toBeNull();
    expect(input('الهاتف').disabled).toBe(true);
    expect(input('السطر الأول').disabled).toBe(true);
  });

  describe('«كلمة المرور»', () => {
    beforeEach(async () => {
      await open('/settings?s=password-policy');
      await answer(POLICY_URL, POLICY);
      await shown('[data-testid="password-policy-form"]');
    });

    it('saves the rules by one button, and says so', async () => {
      await type('أقل عدد حروف', '10');
      await press('حفظ الشروط');
      const put = http.expectOne({ method: 'PUT', url: POLICY_URL });
      expect(put.request.body).toMatchObject({ minLength: 10, maxAgeDays: 0, historyCount: 3, requireSymbol: false });
      put.flush(null);
      await answer(POLICY_URL, { ...POLICY, minLength: 10 });
      expect(text(root().querySelector('[data-testid="settings-saved"]'))).toBe('تم الحفظ');
      expect(input('أقل عدد حروف').value).toBe('10');
    });

    it('a kind of character is ticked with the rest of the card', async () => {
      const box = all('label').find((l) => text(l) === 'رمز')!.querySelector('input')!;
      box.click();
      await settle();
      await press('حفظ الشروط');
      expect(http.expectOne({ method: 'PUT', url: POLICY_URL }).request.body).toMatchObject({ requireSymbol: true, requireDigit: true });
    });

    it('a number out of range or left empty is said, not sent', async () => {
      for (const value of ['3', '']) {
        await type('أقل عدد حروف', value);
        await press('حفظ الشروط');
        http.expectNone({ method: 'PUT', url: POLICY_URL });
        expect(text(root().querySelector('.hub__panel [role="alert"]'))).toBe('أقل عدد حروف: من 6 إلى 128.');
      }
    });

    it('shows the server message when it refuses', async () => {
      await type('أقل عدد حروف', '9');
      await press('حفظ الشروط');
      http.expectOne({ method: 'PUT', url: POLICY_URL }).flush({ title: 'Other.Code', status: 409, detail: 'غيّرها شخص آخر.' }, { status: 409, statusText: 'Conflict' });
      await settle();
      expect(text(root().querySelector('.hub__panel [role="alert"]'))).toBe('غيّرها شخص آخر.');
    });

    it('asks before leaving something unsaved', async () => {
      await type('أقل عدد حروف', '9');
      await press('سجل التغييرات');
      expect(url()).toBe('/settings?s=password-policy');
      await press('تجاهل التغييرات');
      expect(url()).toBe('/settings?s=audit');
    });
  });

  describe('«سجل التغييرات»', () => {
    const row = (over: object): object => ({
      id: 'r1',
      atUtc: '2026-12-24T08:42:00Z',
      action: 'Update',
      module: 'ben',
      entityName: 'Family',
      entityId: '0193a000-0000-7000-8000-000000000042',
      actorId: 'e1',
      actorNameAr: 'منى علي',
      changedColumns: ['MembersCount', 'HasRationCard', 'UpdatedAtUtc'],
      oldValues: { MembersCount: 4, HasRationCard: false, UpdatedAtUtc: '2026-12-01T08:42:00Z' },
      newValues: { MembersCount: 5, HasRationCard: true, UpdatedAtUtc: '2026-12-24T08:42:00Z' },
      redacted: false,
      redactedLabel: null,
      requestMethod: null,
      requestPath: null,
      ...over,
    });
    const log = async (rows: readonly object[], total = rows.length): Promise<URLSearchParams> => {
      let asked = new URLSearchParams();
      await vi.waitFor(async () => {
        await settle();
        const [req] = http.match((r) => r.url === '/api/audit');
        if (!req) throw new Error('/api/audit was not asked for');
        asked = new URLSearchParams(req.request.params.toString());
        req.flush(rows, { headers: { 'X-Total-Count': String(total) } });
      }, 8000);
      await settle();
      return asked;
    };
    const start = async (rows: readonly object[], total?: number): Promise<void> => {
      await open('/settings?s=audit');
      await answer('/api/audit/entities', [{ entityName: 'Family', module: 'ben' }, { entityName: 'Meal', module: 'kit' }]);
      await log(rows, total);
    };
    const rows = (): string[] => all('[data-testid="audit-table"] [data-row-id]').map(text);

    it('says who changed what, how much and when', async () => {
      await start([row({}), row({ id: 'r2', action: 'Create', entityName: 'Meal', module: 'kit', actorId: null, actorNameAr: null, changedColumns: [], oldValues: null })]);
      for (const word of ['أسرة', 'المستفيدين', 'تعديل حقلين', 'منى علي', '24/12/2026 10:42']) expect(rows()[0]).toContain(word);
      for (const word of ['وجبة', 'المطبخ', 'إضافة', 'النظام']) expect(rows()[1]).toContain(word);
    });

    it('a row opens that change in the side window: Arabic names, before and after, and no id', async () => {
      await start([row({ changedColumns: ['MembersCount', 'HasRationCard', 'PriorityId'], oldValues: { MembersCount: 4, HasRationCard: false, PriorityId: null }, newValues: { MembersCount: 5, HasRationCard: true, PriorityId: '0193a000-0000-7000-8000-000000000099' } })]);
      root().querySelector<HTMLElement>('[data-row-id="r1"]')!.click();
      await settle();
      const win = root().querySelector('[data-testid="drawer-window"]')!;
      expect(text(win.querySelector('h2'))).toBe('أسرة');
      expect([...win.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map(text))).toEqual([
        ['عدد الأفراد', '4', '5'],
        ['لديها بطاقة تموين', 'لا', 'نعم'],
        ['الأولوية', '—', 'سجل مرتبط'],
      ]);
      expect(text(win)).not.toMatch(/0193a000|PriorityId|Family/);
      await press('إغلاق');
      expect(root().querySelector('[data-testid="drawer-window"]')).toBeNull();
    });

    it('a hidden health row shows only what the server says of it', async () => {
      await start([row({ redacted: true, redactedLabel: 'بيانات صحية مخفية', changedColumns: [], oldValues: null, newValues: null })]);
      root().querySelector<HTMLElement>('[data-row-id="r1"]')!.click();
      await settle();
      expect(text(root().querySelector('[data-testid="audit-redacted"]'))).toBe('بيانات صحية مخفية');
      expect(root().querySelector('[data-testid="drawer-window"] table')).toBeNull();
    });

    it('pages, with the page in the address', async () => {
      await start([row({})], 45);
      all('.ams-pager button').find((b) => text(b) === '2')!.click();
      const asked = await log([row({ id: 'r9' })], 45);
      expect(asked.get('page')).toBe('1');
      expect(url()).toBe('/settings?s=audit&page=2');
    });

    it('filters from a window, and says when nothing matches, with a way back', async () => {
      await start([row({})]);
      await press('تصفية');
      const kind = input('نوع السجل') as unknown as HTMLSelectElement;
      kind.value = 'Meal';
      kind.dispatchEvent(new Event('change', { bubbles: true }));
      await settle();
      http.expectNone((r) => r.url === '/api/audit'); // nothing is read until the choice is made
      await press('عرض التغييرات');
      expect((await log([])).get('entityName')).toBe('Meal');
      expect(root().querySelector('[data-testid="drawer-window"]')).toBeNull();
      expect(root().textContent).toContain('لا تغييرات بهذه الشروط.');
      await press('مسح التصفية');
      expect((await log([row({})])).get('entityName')).toBeNull();
      expect(rows().length).toBe(1);
    });

    it('an empty log says so', async () => {
      await start([]);
      expect(root().textContent).toContain('لا تغييرات بعد.');
    });
  });

  describe('«إعدادات الوحدات»', () => {
    const links = (): (string | null)[][] => all('[data-testid="module-settings"] a').map((a) => [text(a.querySelector('strong')), a.getAttribute('href')]);

    it('links to each module\'s own settings', async () => {
      held = new Set(['Settings.View', 'Beneficiaries.Settings.Manage', 'Inventory.Warehouses.View', 'Kitchen.Settings.View', 'Finance.Settings.Manage']);
      await open('/settings?s=modules');
      expect(links()).toEqual([
        ['الأسر والكفالات', '/beneficiaries/settings'],
        ['المخزون', '/inventory/setup'],
        ['المطبخ', '/kitchen/setup'],
        ['الحسابات', '/finance/settings'],
      ]);
    });

    it('only to the ones the person may open, naming only what they would find there', async () => {
      held = new Set(['Settings.View', 'Beneficiaries.Settings.Manage', 'Inventory.Settings.Manage', 'Finance.Settings.Manage']);
      await open('/settings?s=modules');
      expect(links()).toEqual([
        ['الأسر والكفالات', '/beneficiaries/settings'],
        ['المخزون', '/inventory/setup'],
        ['الحسابات', '/finance/settings'],
      ]);
      const inventory = text(root().querySelector('[data-module="invsetup"]'));
      expect(inventory).toContain('الإعدادات');
      expect(inventory).not.toContain('المخازن وأمناؤها');
    });

    it('RR: the app-wide settings permission alone opens no module, and the section says so', async () => {
      held = new Set(['Settings.View']);
      await open('/settings?s=modules');
      expect(links()).toEqual([]);
      expect(text(root().querySelector('[data-testid="module-settings"]'))).toContain('لا توجد وحدة يمكنك فتح إعداداتها.');
    });
  });
});
