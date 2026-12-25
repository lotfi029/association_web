import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withRouterConfig } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { LEGACY_ROUTES } from '@core/router/legacy-routes';
import type { DeletionLogItem, KitchenWarehouseItem, LineLeftover } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { reader, refusal, screen, words } from '@features/kitchen/meals-out/hand-out.fixture';
// The sections' chunks, loaded with this file: a test then times no download, only the page.
import '@features/kitchen/deletion/deletion-log-page';
import '@features/kitchen/masters/meal-categories-tab';
import '@features/kitchen/settings/warehouses-and-defaults';
import { hubRoutes } from './app.pages';

@Component({ template: '' })
class Blank {}

const API = '/api/kitchen';
const SETTINGS = `${API}/settings`;
const WAREHOUSES = `${API}/warehouses`;
const RETIREMENT = `${WAREHOUSES}/store-retirement`;
const LEFTOVERS = `${API}/production-lines/leftovers`;
const FUNDS = `${API}/lookups/funds`;
const ALL_WAREHOUSES = `${API}/lookups/warehouses`;
const CATEGORIES = `${API}/meal-categories`;
const MEALS = `${API}/meals`;
const LOG = `${API}/deletion-log`;

const MEALS_VIEW = 'Kitchen.Meals.View';
const SETTINGS_VIEW = 'Kitchen.Settings.View';
const PRODUCTION_VIEW = 'Kitchen.Production.View';
/** What the seeded roles hold of this page (`KitchenRoleSeeder.cs`). */
const COOK = [MEALS_VIEW, SETTINGS_VIEW, PRODUCTION_VIEW, 'Kitchen.Production.Produce'];
const MANAGER = [...COOK, 'Kitchen.Meals.Update', 'Kitchen.Meals.Delete', 'Kitchen.Settings.Update'];

const listed = (over: Partial<KitchenWarehouseItem>): KitchenWarehouseItem => ({
  id: 'k1', warehouseId: 'w1', warehouseCode: 'WH_1', warehouseNameAr: 'مخزن المطبخ', warehouseIsActive: true, isDefault: true, sortOrder: 1, openLines: 2, ...over,
});
const TWO = [listed({}), listed({ id: 'k2', warehouseId: 'w2', warehouseNameAr: 'مخزن الفرع', isDefault: false, sortOrder: 2, openLines: 0 })];
const SAVED = { defaultFundId: 'f1', defaultFundNameAr: 'صندوق الإنتاج', defaultWarehouseId: 'w1', defaultWarehouseNameAr: 'مخزن المطبخ' };
const FUND_LIST = [
  { id: 'f1', code: 'F1', nameAr: 'صندوق الإنتاج', isActive: true },
  { id: 'f2', code: 'F2', nameAr: 'الصندوق العام', isActive: true },
];
const WAREHOUSE_LIST = ['w1 مخزن المطبخ', 'w2 مخزن الفرع', 'w3 المخزن الرئيسي'].map((x) => ({ id: x.slice(0, 2), code: x.slice(0, 2), nameAr: x.slice(3), isActive: true, fundId: null }));
const NONE = { status: 'None', code: null, message: null, atUtc: null };

/** «الإعدادات» of the kitchen as a person uses it: the real route, sections and redirects, and only the server answered here. */
describe('the kitchen\'s «الإعدادات»', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;
  const root = (): HTMLElement => harness.fixture.nativeElement as HTMLElement;
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    harness.detectChanges();
  };
  const page = reader(root, settle);
  const url = (): string => TestBed.inject(Router).url;
  const sections = (): string[] => page.all('[data-testid="section-list"] [data-section]').map(words);
  const current = (): string => words(root().querySelector('[data-testid="section-list"] [aria-current="page"]'));
  const question = (): string => page.all('[role="dialog"] h2, [role="dialog"] h3').map(words).find((t) => t === 'تغييرات لم تُحفظ') ?? '';

  beforeEach(() => {
    localStorage.clear();
    screen();
  });
  afterEach(() => {
    screen();
    TestBed.resetTestingModule();
  });

  async function open(held: readonly string[], to: string): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [...LEGACY_ROUTES.filter((r) => r.path?.startsWith('kitchen')), ...hubRoutes().filter((r) => r.path === 'kitchen/setup'), { path: '**', component: Blank }],
          withRouterConfig({ canceledNavigationResolution: 'computed' }),
        ),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PermissionService, useValue: { employeeId: signal('e1'), has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)) } },
        { provide: ReferenceStore, useValue: { employeeNames: signal(new Map([['e1', { id: 'e1', fullNameAr: 'سارة محمود' }]])), resolveEmployeeNames: () => undefined } },
      ],
    });
    harness = await RouterTestingHarness.create();
    http = TestBed.inject(HttpTestingController);
    await harness.navigateByUrl(to);
    await vi.waitFor(async () => {
      await settle();
      if (!root().querySelector('.hub__panel--side > *') && url() !== '/not-authorized') throw new Error(`nothing opened at ${url()}`);
    }, 8000);
  }
  /** Answers every open read by its address; an address that is not here stays unanswered and fails the test that needs it. */
  async function answer(bodies: Readonly<Record<string, unknown>>): Promise<void> {
    await settle();
    for (const [address, body] of Object.entries(bodies)) http.match((r) => r.method === 'GET' && r.url === address).forEach((r) => r.flush(body as object));
    await settle();
  }
  const asked = (address: string): boolean => http.match((r) => r.method === 'GET' && r.url === address).length > 0;

  describe('the sections', () => {
    it('are three, listed at the side, and picking one puts it in the address', async () => {
      await open(COOK, '/kitchen/setup');
      expect(words(root().querySelector('ams-page-header h1'))).toBe('إعدادات المطبخ');
      expect(sections()).toEqual(['تصنيفات الوجبات', 'المخازن والقيم الافتراضية', 'سجل الحذف']);
      expect(current()).toBe('تصنيفات الوجبات');
      await page.press('سجل الحذف');
      expect(url()).toBe('/kitchen/setup?tab=log');
      expect(current()).toBe('سجل الحذف');
    });

    it.each([
      [[MEALS_VIEW], ['تصنيفات الوجبات']],
      [[SETTINGS_VIEW], ['المخازن والقيم الافتراضية', 'سجل الحذف']],
    ])('show only to who may open them: %s', async (held, seen) => {
      await open(held, '/kitchen/setup');
      expect(sections()).toEqual(seen);
    });

    it('the deletion log is not for who only sees the lines: its read would be refused', async () => {
      await open([MEALS_VIEW, PRODUCTION_VIEW], '/kitchen/setup?tab=log');
      expect(url()).toBe('/not-authorized');
      expect(asked(LOG)).toBe(false);
    });

    it.each([
      ['/kitchen/setup?tab=categories', 'تصنيفات الوجبات'],
      ['/kitchen/masters?tab=categories', 'تصنيفات الوجبات'],
      ['/kitchen/setup?tab=production-settings', 'المخازن والقيم الافتراضية'],
      ['/kitchen/setup?tab=kitchen-warehouses', 'المخازن والقيم الافتراضية'],
      ['/kitchen/setup?tab=kitchens', 'المخازن والقيم الافتراضية'],
      ['/kitchen/setup?tab=seasons', 'المخازن والقيم الافتراضية'],
      ['/kitchen/kitchens', 'المخازن والقيم الافتراضية'],
      ['/kitchen/deletion-log', 'سجل الحذف'],
    ])('%s opens «%s»', async (from, section) => {
      await open(COOK, from);
      expect(current()).toBe(section);
    });
  });

  describe('«المخازن والقيم الافتراضية»', () => {
    const radios = (): HTMLInputElement[] => page.all<HTMLInputElement>('input[type="radio"]');
    const chosen = (): string => words(radios().find((r) => r.checked)?.closest('label'));
    const pick = async (name: string): Promise<void> => {
      radios().find((r) => words(r.closest('label')).startsWith(name))!.click();
      await settle();
    };
    const card = (heading: string): HTMLElement => page.all<HTMLElement>('ams-settings-card').find((c) => words(c.querySelector('h2')) === heading)!;
    const said = (heading: string): string => words(card(heading).querySelector('[role="alert"]'));
    const done = (heading: string): string => words(card(heading).querySelector('[data-testid="settings-saved"]'));
    const start = async (held: readonly string[] = MANAGER, over: Readonly<Record<string, unknown>> = {}): Promise<void> => {
      await open(held, '/kitchen/setup?tab=production-settings');
      await answer({ [SETTINGS]: SAVED, [WAREHOUSES]: TWO, [FUNDS]: FUND_LIST, [ALL_WAREHOUSES]: WAREHOUSE_LIST, [RETIREMENT]: NONE, [LEFTOVERS]: [], ...over });
    };
    const put = () => http.expectOne({ method: 'PUT', url: SETTINGS });

    it('sets the default warehouse in one place, with the kitchen warehouses and the default fund', async () => {
      await start();
      expect(page.all('[data-testid="kw-rows"] li').map((li) => [...li.querySelectorAll('label strong, label .kw-meta, label ams-pill')].map(words))).toEqual([
        ['مخزن المطبخ', 'بنود مفتوحة: 2', 'الافتراضي'],
        ['مخزن الفرع', 'لا بنود مفتوحة'],
      ]);
      expect(chosen()).toContain('مخزن المطبخ');
      expect(page.field('الصندوق الافتراضي').value).toBe('f1');
      // Nowhere else on the page: no second list of the default, no «اجعله الافتراضي».
      expect(page.has('المخزن الافتراضي')).toBe(false);
      expect(words(root())).not.toContain('اجعله');
    });

    it('one save sends the fund and the warehouse in one call, and says so', async () => {
      await start();
      await pick('مخزن الفرع');
      await page.type(page.field('الصندوق الافتراضي'), 'f2');
      await page.press('حفظ القيم الافتراضية');
      const call = put();
      expect(call.request.body).toEqual({ defaultFundId: 'f2', defaultWarehouseId: 'w2' });
      call.flush({ defaultFundId: 'f2', defaultFundNameAr: 'الصندوق العام', defaultWarehouseId: 'w2', defaultWarehouseNameAr: 'مخزن الفرع' });
      await settle();
      expect(done('مخازن المطبخ')).toBe('تم الحفظ');
      expect(chosen()).toContain('الافتراضي');
      expect(chosen()).toContain('مخزن الفرع');
      expect(page.field('الصندوق الافتراضي').value).toBe('f2');
      http.expectNone((r) => r.url.endsWith('/default'));
    });

    it('a warehouse that was not changed is not sent: a stopped one would refuse the fund with it', async () => {
      await start(MANAGER, { [WAREHOUSES]: [listed({ warehouseIsActive: false }), TWO[1]] });
      await page.type(page.field('الصندوق الافتراضي'), '');
      await page.press('حفظ القيم الافتراضية');
      expect(put().request.body).toEqual({ defaultFundId: null, defaultWarehouseId: null });
    });

    it('a stopped warehouse cannot be chosen as the default', async () => {
      await start(MANAGER, { [WAREHOUSES]: [TWO[0], { ...TWO[1], warehouseIsActive: false }] });
      expect(radios().map((r) => r.disabled)).toEqual([false, true]);
      expect(words(radios()[1].closest('label'))).toContain('غير نشط');
    });

    it('a refused save shows the server\'s sentence in the card and keeps what was chosen', async () => {
      await start();
      await pick('مخزن الفرع');
      await page.press('حفظ القيم الافتراضية');
      const { body, options } = refusal('KitchenWarehouse.NotOnList', 'المخزن ليس من مخازن المطبخ.');
      put().flush(body, options);
      await settle();
      expect(said('مخازن المطبخ')).toBe('المخزن ليس من مخازن المطبخ.');
      expect(chosen()).toContain('مخزن الفرع');
    });

    it('a warehouse is added by its own card, never as a second way to set the default', async () => {
      await start();
      const options = [...page.field('المخزن').querySelectorAll('option')].map(words);
      expect(options).toEqual(['اختر مخزنًا', 'المخزن الرئيسي']);
      expect(page.field('المخزن').value).toBe('');
      await pick('مخزن الفرع');
      await page.type(page.field('المخزن'), 'w3');
      await page.press('إضافة المخزن');
      const call = http.expectOne({ method: 'POST', url: WAREHOUSES });
      expect(call.request.body).toEqual({ warehouseId: 'w3', makeDefault: false });
      call.flush({ id: 'k3' });
      await answer({ [WAREHOUSES]: [...TWO, listed({ id: 'k3', warehouseId: 'w3', warehouseNameAr: 'المخزن الرئيسي', isDefault: false, sortOrder: 3, openLines: 0 })] });
      expect(done('إضافة مخزن')).toBe('تم الحفظ');
      expect(radios()).toHaveLength(3);
      // The other card's choice is still there, and still not saved.
      expect(chosen()).toContain('مخزن الفرع');
      expect(words(card('مخازن المطبخ'))).toContain('لم تُحفظ التغييرات بعد.');
    });

    it('a refused addition is said in its own card', async () => {
      await start();
      await page.type(page.field('المخزن'), 'w3');
      await page.press('إضافة المخزن');
      const { body, options } = refusal('KitchenWarehouse.AlreadyListed', 'المخزن مضاف من قبل.');
      http.expectOne({ method: 'POST', url: WAREHOUSES }).flush(body, options);
      await settle();
      expect(said('إضافة مخزن')).toBe('المخزن مضاف من قبل.');
      expect(card('مخازن المطبخ').querySelector('[role="alert"]')).toBeNull();
      expect(page.field('المخزن').value).toBe('w3');
    });

    it('a warehouse that is not the default is removed after a question; a refusal stays in it', async () => {
      await start();
      expect(page.buttons().filter((b) => b === 'إزالة')).toHaveLength(1);
      await page.press('إزالة');
      const ask = (): HTMLElement => page.byId('confirm-window')!;
      expect(words(ask())).toContain('مخزن الفرع');
      const confirm = async (): Promise<void> => {
        [...ask().querySelectorAll('button')].find((b) => words(b) === 'إزالة')!.click();
        await settle();
      };
      await confirm();
      const { body, options } = refusal('KitchenWarehouse.InUse', 'بنود مفتوحة تستخدم المخزن: KPO_000140');
      http.expectOne({ method: 'DELETE', url: `${WAREHOUSES}/k2` }).flush(body, options);
      await settle();
      expect(words(ask().querySelector('[role="alert"]'))).toContain('بنود مفتوحة تستخدم المخزن');
      await confirm();
      http.expectOne({ method: 'DELETE', url: `${WAREHOUSES}/k2` }).flush(null);
      await answer({ [WAREHOUSES]: [TWO[0]] });
      expect(page.byId('confirm-window')).toBeNull();
      expect(radios()).toHaveLength(1);
    });

    it('removing the warehouse just chosen as the default takes the choice back', async () => {
      await start();
      await pick('مخزن الفرع');
      await page.press('إزالة');
      [...page.byId('confirm-window')!.querySelectorAll('button')].find((b) => words(b) === 'إزالة')!.click();
      await settle();
      http.expectOne({ method: 'DELETE', url: `${WAREHOUSES}/k2` }).flush(null);
      await answer({ [WAREHOUSES]: [TWO[0]] });
      expect(chosen()).toContain('مخزن المطبخ');
      expect(words(card('مخازن المطبخ'))).not.toContain('لم تُحفظ التغييرات بعد.');
    });

    it('says so when no warehouse is on the list yet', async () => {
      await start(MANAGER, { [WAREHOUSES]: [], [SETTINGS]: { ...SAVED, defaultWarehouseId: null, defaultWarehouseNameAr: null } });
      expect(words(root())).toContain('لا يمكن إنشاء بند إنتاج قبل إضافة مخزن.');
    });

    it('a person who may not edit reads only, and nothing is asked for that they cannot use', async () => {
      await open(COOK, '/kitchen/setup?tab=production-settings');
      expect([FUNDS, ALL_WAREHOUSES].filter(asked)).toEqual([]);
      await answer({ [SETTINGS]: SAVED, [WAREHOUSES]: TWO, [RETIREMENT]: NONE, [LEFTOVERS]: [] });
      expect(chosen()).toContain('مخزن المطبخ');
      expect(radios().every((r) => r.disabled)).toBe(true);
      const fund = page.field('الصندوق الافتراضي');
      expect(fund.disabled).toBe(true);
      expect(words(fund.querySelector('option:checked'))).toBe('صندوق الإنتاج');
      for (const label of ['حفظ القيم الافتراضية', 'إضافة المخزن', 'إزالة']) expect(page.buttons()).not.toContain(label);
      expect(page.has('المخزن')).toBe(false);
    });

    it('a failed read says so and is tried again', async () => {
      await open(COOK, '/kitchen/setup?tab=production-settings');
      http.expectOne({ method: 'GET', url: WAREHOUSES }).flush(null, { status: 500, statusText: 'x' });
      await answer({ [SETTINGS]: SAVED, [RETIREMENT]: NONE, [LEFTOVERS]: [] });
      expect(words(root())).toContain('تعذّر تحميل مخازن المطبخ.');
      await page.press('إعادة المحاولة');
      await answer({ [SETTINGS]: SAVED, [WAREHOUSES]: TWO });
      expect(radios()).toHaveLength(2);
    });

    describe('leaving', () => {
      const typed: readonly (readonly [string, () => Promise<void>])[] = [
        ['a default warehouse', () => pick('مخزن الفرع')],
        ['a default fund', () => page.type(page.field('الصندوق الافتراضي'), 'f2')],
        ['a warehouse to add', () => page.type(page.field('المخزن'), 'w3')],
      ];
      it.each(typed)('another section asks first about %s that is not saved', async (_what, change) => {
        await start();
        await change();
        await page.press('سجل الحذف');
        expect(url()).toBe('/kitchen/setup?tab=production-settings');
        expect(question()).not.toBe('');
        await page.press('متابعة التعديل');
        expect(url()).toBe('/kitchen/setup?tab=production-settings');
        await page.press('سجل الحذف');
        await page.press('تجاهل التغييرات');
        expect(url()).toBe('/kitchen/setup?tab=log');
      });

      it('another page asks too, and staying keeps the choice', async () => {
        await start();
        await pick('مخزن الفرع');
        void TestBed.inject(Router).navigateByUrl('/home');
        await settle();
        expect(question()).not.toBe('');
        await page.press('متابعة التعديل');
        expect(url()).toBe('/kitchen/setup?tab=production-settings');
        expect(chosen()).toContain('مخزن الفرع');
      });

      it('asks nothing when nothing changed, or when a choice was put back', async () => {
        await start();
        await pick('مخزن الفرع');
        await pick('مخزن المطبخ');
        await page.press('سجل الحذف');
        expect(url()).toBe('/kitchen/setup?tab=log');
      });
    });

    describe('what else is kept here', () => {
      const LEFT: LineLeftover = {
        lineId: 'l1', number: 'KPO_000140', nameAr: 'عدس الجمعة', warehouseId: 'w1', warehouseNameAr: 'مخزن المطبخ', plannedDate: '2026-12-20', closedAtUtc: null,
        items: [{ itemId: 'i1', itemNameAr: 'أرز', stockUomNameAr: 'كجم', qty: 2.5 }],
      };

      it('leftovers on closed lines are returned from here until «المخزن» lists them', async () => {
        await start(MANAGER, { [LEFTOVERS]: [LEFT] });
        expect(words(page.byId('kw-leftovers'))).toContain('عدس الجمعة');
        await page.press('إرجاع للمخزن');
        // The line's own window; what happens in it is `closed-line-leftovers.spec.ts`.
        expect(asked('/api/kitchen/production-lines/l1')).toBe(true);
        expect(page.byId('drawer-close')).not.toBeNull();
      });

      it('leftovers are not asked for without the lines\' permission', async () => {
        await open([SETTINGS_VIEW], '/kitchen/setup?tab=production-settings');
        expect(asked(LEFTOVERS)).toBe(false);
        expect(page.byId('kw-leftovers')).toBeNull();
      });

      it('an unfinished move of the old store says so, and runs only for who may edit', async () => {
        await start(MANAGER, { [RETIREMENT]: { status: 'Failed', code: 'x', message: 'المخزن الافتراضي غير نشط.', atUtc: null } });
        expect(words(page.byId('kw-retirement'))).toContain('المخزن الافتراضي غير نشط.');
        await page.press('تشغيل النقل الآن');
        http.expectOne({ method: 'POST', url: `${RETIREMENT}/run` }).flush({ ...NONE, status: 'Done' });
        await answer({ [RETIREMENT]: { ...NONE, status: 'Done' }, [WAREHOUSES]: TWO, [LEFTOVERS]: [] });
        expect(page.byId('kw-retirement')).toBeNull();
      });

      it('a reader sees the move\'s note without its button', async () => {
        await start(COOK, { [RETIREMENT]: { ...NONE, status: 'Pending' } });
        expect(page.byId('kw-retirement')).not.toBeNull();
        expect(page.buttons()).not.toContain('تشغيل النقل الآن');
      });
    });
  });

  describe('«تصنيفات الوجبات»', () => {
    const MAIN = { id: 'c1', nameAr: 'وجبات رئيسية', isActive: true };
    const SOUPS = { id: 'c2', nameAr: 'شوربات', isActive: false };
    const rows = (): string[][] => page.all('[data-row-id]').map((r) => [...r.querySelectorAll('td')].map(words));
    const start = async (held: readonly string[] = MANAGER): Promise<void> => {
      await open(held, '/kitchen/setup?tab=categories');
      await answer({ [CATEGORIES]: [SOUPS, MAIN], [MEALS]: [{ id: 'm1', categoryId: 'c1' }, { id: 'm2', categoryId: 'c1' }, { id: 'm3', categoryId: null }] });
    };

    it('lists each category with its meals and its state, the active first', async () => {
      await start();
      expect(rows().map((r) => r.slice(0, 3))).toEqual([['وجبات رئيسية', '2', 'نشط'], ['شوربات', '0', 'غير نشط']]);
      await page.type(page.field('بحث'), 'شور');
      expect(rows()).toHaveLength(1);
      await page.type(page.field('الحالة'), 'active');
      expect(words(root())).toContain('لا نتائج للبحث.');
    });

    it('the meals are «—» while their count is not known', async () => {
      await open(COOK, '/kitchen/setup?tab=categories');
      http.expectOne((r) => r.url === MEALS).flush(null, { status: 500, statusText: 'x' });
      await answer({ [CATEGORIES]: [MAIN] });
      expect(rows()[0][1]).toBe('—');
    });

    it('a new one is saved from the side window, and an empty name is not sent', async () => {
      await start();
      await page.press('تصنيف جديد');
      await page.press('حفظ التصنيف');
      expect(words(page.byId('kcat-form'))).toContain('اسم التصنيف مطلوب.');
      await page.type(page.field('اسم التصنيف'), ' حلويات ');
      await page.press('حفظ التصنيف');
      const call = http.expectOne({ method: 'POST', url: CATEGORIES });
      expect(call.request.body).toEqual({ nameAr: 'حلويات' });
      call.flush({ id: 'c3' });
      await answer({ [CATEGORIES]: [SOUPS, MAIN, { id: 'c3', nameAr: 'حلويات', isActive: true }] });
      expect(page.byId('kcat-form')).toBeNull();
      expect(rows()).toHaveLength(3);
    });

    it('a row opens its window to rename it; the refusal is shown there', async () => {
      await start();
      root().querySelector<HTMLElement>('[data-row-id="c1"]')!.click();
      await settle();
      expect(page.field('اسم التصنيف').value).toBe('وجبات رئيسية');
      await page.type(page.field('اسم التصنيف'), 'شوربات');
      await page.press('حفظ التصنيف');
      const { body, options } = refusal('MealCategory.NameTaken', 'الاسم مستخدم.');
      http.expectOne({ method: 'PUT', url: `${CATEGORIES}/c1` }).flush(body, options);
      await settle();
      expect(words(page.byId('kcat-form'))).toContain('الاسم مستخدم.');
    });

    it('is stopped and deleted from its row', async () => {
      await start();
      await page.press('إلغاء التفعيل');
      const call = http.expectOne({ method: 'PUT', url: `${CATEGORIES}/c1/active` });
      expect(call.request.body).toEqual({ isActive: false });
      call.flush(null);
      await answer({ [CATEGORIES]: [SOUPS, { ...MAIN, isActive: false }] });
      await page.press('حذف');
      expect(http.match((r) => r.url.startsWith(`${CATEGORIES}/`) && r.url.includes('preview'))).toHaveLength(1);
    });

    it('a reader is offered nothing that changes them', async () => {
      await start(COOK);
      expect(rows()).toHaveLength(2);
      for (const label of ['تصنيف جديد', 'تعديل', 'تفعيل', 'إلغاء التفعيل', 'حذف']) expect(page.buttons()).not.toContain(label);
      root().querySelector<HTMLElement>('[data-row-id="c1"]')!.click();
      await settle();
      expect(root().querySelector('[role="dialog"]')).toBeNull();
    });

    it('leaving with a name typed and not saved asks first', async () => {
      await start();
      await page.press('تصنيف جديد');
      await page.type(page.field('اسم التصنيف'), 'حلويات');
      void TestBed.inject(Router).navigateByUrl('/home');
      await settle();
      expect(url()).toBe('/kitchen/setup?tab=categories');
      await page.press('تجاهل التغييرات');
      expect(url()).toBe('/home');
    });
  });

  describe('«سجل الحذف»', () => {
    const entry = (over: Partial<DeletionLogItem>): DeletionLogItem => ({
      id: 'd1', entity: 'ProductionLine', entityId: 'x', number: 'KPO_000140', reason: 'سُجّل مرتين', cancelledInvDocs: 'SE_000001, SE_000002', rowCount: 6, employeeId: 'e1',
      atUtc: '2026-12-20T08:00:00Z', ...over,
    });
    const MEAL = entry({ id: 'd2', entity: 'Meal', number: null, reason: 'لم تعد تُقدَّم', cancelledInvDocs: null, rowCount: 1, employeeId: null });
    const rows = (): string[] => page.all('[data-row-id]').map(words);
    const start = async (items: readonly DeletionLogItem[] = [entry({}), MEAL]): Promise<void> => {
      await open(COOK, '/kitchen/setup?tab=log');
      await answer({ [LOG]: items });
    };

    it('says what was deleted, why, by whom and when', async () => {
      await start();
      expect(page.all('thead th').map(words)).toEqual(['السجل', 'السبب', 'السجلات المحذوفة', 'حذفه', 'الوقت']);
      for (const word of ['بند إنتاج', 'KPO_000140', 'سُجّل مرتين', '6', 'سارة محمود', '20/12/2026']) expect(rows()[0]).toContain(word);
      expect(rows()[1]).toContain('—');
    });

    it('is searched by number or reason, and narrowed to one kind of record', async () => {
      await start();
      await page.type(page.field('بحث'), 'kpo_');
      expect(rows()).toHaveLength(1);
      await page.type(page.field('بحث'), '');
      expect([...page.field('نوع السجل').querySelectorAll('option')].map(words)).toEqual(['كل الأنواع', 'بند إنتاج (1)', 'وجبة (1)']);
      await page.type(page.field('نوع السجل'), 'Meal');
      expect(rows()).toHaveLength(1);
      expect(rows()[0]).toContain('لم تعد تُقدَّم');
      await page.type(page.field('بحث'), 'KPO');
      expect(words(root())).toContain('لا نتائج للبحث.');
    });

    it('a row opens that deletion in the side window', async () => {
      await start();
      root().querySelector<HTMLElement>('[data-row-id="d1"]')!.click();
      await settle();
      http.expectOne(`${LOG}/d1`).flush({ item: entry({}), snapshotJson: null });
      await settle();
      const win = page.byId('record-window')!;
      expect(words(win)).toContain('حذف بند إنتاج');
      expect([...win.querySelectorAll('li')].map(words)).toEqual(['SE_000001', 'SE_000002']);
      expect(url()).toBe('/kitchen/setup?tab=log&open=d1');
      await page.press('إغلاق');
      expect(url()).toBe('/kitchen/setup?tab=log');
    });

    it('an empty log and a refused read each say so', async () => {
      await start([]);
      expect(words(root())).toContain('لا عمليات حذف مسجّلة.');
      TestBed.resetTestingModule();
      await open(COOK, '/kitchen/setup?tab=log');
      http.expectOne(LOG).flush(null, { status: 500, statusText: 'x' });
      await settle();
      expect(page.buttons()).toContain('إعادة المحاولة');
    });
  });
});
