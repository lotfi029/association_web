import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withRouterConfig } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { LEGACY_ROUTES } from '@core/router/legacy-routes';
import { reader, refusal, screen, words } from '@features/kitchen/meals-out/hand-out.fixture';
// The sections' chunks, loaded with this file: a test then times no download, only the page.
import '@features/inventory/settings/inventory-settings-page';
import '@features/inventory/settings/setup-keywords';
import '@features/inventory/warehouses/list/warehouses-list';
import { hubRoutes } from './app.pages';

@Component({ template: '' })
class Blank {}

const TYPES = '/api/suppliers/types';
const TYPE_RULES = '/api/suppliers/type-rules';
const UOMS = '/api/inventory/uoms';
const CONVERSIONS = '/api/inventory/uom-conversions';
const GROUPS ='/api/inventory/item-groups';
const ATTRIBUTES = '/api/inventory/item-attributes';
const SETTINGS = '/api/inventory/settings';
const WAREHOUSES = '/api/inventory/warehouses';
const CHECK = '/api/inventory/lending/reconcile';
const ITEMS = '/api/inventory/items';

/** What a new database answers (`InventorySettingsSeeder.cs`, the keys in the order of the API). An API before association_docs#293 also
 * lists `Inventory.LowStockCheckIntervalMinutes`. */
const SEEDED = {
  'Inventory.DefaultWarehouseId': '(none)',
  'Inventory.RequireDistributionProof': 'false',
  'Kitchen.MealCostTarget': '(none)',
  'Lending.DefaultPeriodDays': '90',
  'Lending.DueSoonDays': '7',
  'Lending.OpenFollowUpDays': '180',
  'Lending.PledgeRequired': 'false',
};
const saved = (over: Readonly<Record<string, string>>) =>
  Object.entries({ ...SEEDED, ...over }).map(([key, value]) => ({ key, value, category: key.split('.')[0], description: 'English' }));
const store = (id: string, nameAr: string, over: object = {}) => ({
  id, code: id, nameAr, warehouseType: 'Main', address: null, notes: null, isActive: true, isKitchenStore: false, categoryId: 'c1', categoryNameAr: 'عام', outsideMainStock: false, ...over,
});
const CATEGORIES = '/api/inventory/warehouse-categories';
const category = (id: string, nameAr: string, over: object = {}) => ({ id, code: `WC-${id}`, nameAr, isActive: true, isGeneral: false, outsideMainStock: false, notes: null, sortOrder: 1, warehouseCount: 0, ...over });
const STORES = [store('w1', 'المخزن الرئيسي'), store('w2', 'مخزن سنورس')];

/** What the two default roles of the inventory hold of this page (`RoleCatalog.cs`). */
const STOREKEEPER = [
  'Inventory.Warehouses.View', 'Inventory.Categories.View', 'Inventory.ItemAttributes.View', 'Inventory.Products.View',
  'Inventory.Units.View', 'Inventory.Suppliers.View', 'Inventory.Stock.View',
];
const MANAGER = [...STOREKEEPER, 'Inventory.Settings.Manage'];

/** «الإعدادات» of the inventory as a person uses it: the real route, sections and redirects, and only the server answered here. */
describe('the inventory\'s «الإعدادات»', () => {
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
  const sections = (): string[] => page.all('[data-testid="section-list"] [data-section]').map((b) => [...b.children].map(words).join(' : '));
  const current = (): string => words(root().querySelector('[data-testid="section-list"] [aria-current="page"]'));

  const tick = (label: string): HTMLInputElement => page.all('label').find((l) => words(l) === label)!.querySelector('input')!;
  const search = async (text: string): Promise<void> => {
    const box = root().querySelector<HTMLInputElement>('[data-testid="section-list"] input[type="search"]')!;
    box.dispatchEvent(new Event('focus'));
    // The focus asks for the names the search also finds a section by; they come from a file loaded on first need, which can
    // take longer than a few turns of the loop. Wait for that file, so the names are there when the text is typed.
    await import('@features/inventory/settings/setup-keywords');
    await settle();
    await page.type(box, text);
  };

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
          [...LEGACY_ROUTES.filter((r) => r.path?.startsWith('inventory')), ...hubRoutes().filter((r) => r.path === 'inventory/setup'), { path: '**', component: Blank }],
          withRouterConfig({ canceledNavigationResolution: 'computed' }),
        ),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PermissionService, useValue: { employeeId: signal('e1'), has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)) } },
      ],
    });
    harness = await RouterTestingHarness.create();
    http = TestBed.inject(HttpTestingController);
    await harness.navigateByUrl(to);
    await vi.waitFor(async () => {
      await settle();
      if (!root().querySelector('.hub__panel > *') && url() !== '/not-authorized') throw new Error(`nothing opened at ${url()}`);
    }, 8000);
  }

  /** Answers every open read by its address; an address that is not here stays unanswered and fails the test that needs it. */
  async function answer(bodies: Readonly<Record<string, unknown>>): Promise<void> {
    await settle();
    for (const [address, body] of Object.entries(bodies)) http.match((r) => r.method === 'GET' && r.url.split('?')[0] === address).forEach((r) => r.flush(body as object));
    await settle();
  }

  describe('the sections', () => {
    it('are seven, listed at the side, and picking one puts it in the address', async () => {
      await open(MANAGER, '/inventory/setup');
      expect(words(root().querySelector('ams-page-header h1'))).toBe('إعدادات المخزون');
      expect(sections()).toEqual(['المخازن', 'الفئات', 'الأقسام', 'السمات', 'الوحدات والتحويل', 'أنواع الموردين', 'الإعدادات']);
      expect(current()).toBe('المخازن');
      await page.press('الإعدادات');
      expect(url()).toBe('/inventory/setup?tab=settings');
      expect(current()).toBe('الإعدادات');
    });

    it('the search finds a section by its name, and a setting by its own', async () => {
      await open(MANAGER, '/inventory/setup');
      await search('الوحدات');
      expect(sections()).toEqual(['الوحدات والتحويل']);
      await search('قرب الموعد');
      expect(sections()).toEqual(['الإعدادات : «قرب الموعد» قبل (يوم)']);
      root().querySelector<HTMLElement>('[data-section="settings"]')!.click();
      await settle();
      expect(url()).toBe('/inventory/setup?tab=settings');
    });

    it('the search finds a card of the settings, the check of the balances only for who sees it', async () => {
      await open(MANAGER, '/inventory/setup');
      await search('مطابقة');
      expect(sections()).toEqual(['الإعدادات : مطابقة الأرصدة']);
      await search('الإعارة');
      expect(sections()).toEqual(['الإعدادات : الإعارة']);
      TestBed.resetTestingModule();
      await open(['Inventory.Settings.Manage'], '/inventory/setup');
      await search('مطابقة');
      expect(sections()).toEqual([]);
    });

    it('the search finds a section by a name in its list, and reads only the lists the person may open', async () => {
      await open(['Inventory.Categories.View', 'Inventory.Units.View'], '/inventory/setup?tab=uoms');
      await answer({ [UOMS]: [] });
      await search('كرتونة');
      expect(sections()).toEqual([]);
      expect(http.match((r) => /warehouses|warehouse-categories|item-attributes|suppliers/.test(r.url))).toEqual([]);
      await answer({ [UOMS]: [{ id: 'u1', nameAr: 'كرتونة' }], [GROUPS]: [{ id: 'g1', nameAr: 'أغذية' }] });
      expect(sections()).toEqual(['الوحدات والتحويل : كرتونة']);
      await search('اغذيه');
      expect(sections()).toEqual(['الأقسام : أغذية']);
    });
  });

  /** Every read of `address` fails; then the section says so, and «إعادة المحاولة» brings `rows`. */
  const failsThenLoads = async (address: string, message: string, rows: unknown, shows: string): Promise<void> => {
    http.match((r) => r.url.split('?')[0] === address).forEach((r) => r.flush('', { status: 500, statusText: 'x' }));
    await settle();
    expect(words(root().querySelector('.hub__panel [role="alert"]'))).toContain(message);
    await page.press('إعادة المحاولة');
    await answer({ [address]: rows });
    expect(words(root().querySelector('.hub__panel'))).toContain(shows);
  };
  /** Another page is asked for while something is typed: it waits for the answer, and «تجاهل التغييرات» goes on. */
  const asksBeforeLeaving = async (): Promise<void> => {
    const at = url();
    void TestBed.inject(Router).navigateByUrl('/home');
    await settle();
    expect(url()).toBe(at);
    await page.press('تجاهل التغييرات');
    expect(url()).toBe('/home');
  };
  const row = (name: string): HTMLElement => {
    const found = page.all<HTMLElement>('.hub__panel [data-row-id]').find((r) => words(r).includes(name));
    if (!found) throw new Error(`no row «${name}» in: ${page.all('.hub__panel [data-row-id]').map(words).join(' | ')}`);
    return found;
  };
  const cells = (name: string): string[] => [...row(name).children].map(words);
  const buttonsOf = (name: string): string[] => [...row(name).querySelectorAll('button')].map(words);

  describe('«المخازن»', () => {
    const TAB = '/inventory/setup?tab=warehouses';
    const VIEW = ['Inventory.Warehouses.View'];

    it('lists each warehouse with its code, kind, category, address and state', async () => {
      await open(VIEW, TAB);
      await answer({ [WAREHOUSES]: [store('w1', 'المخزن الرئيسي', { code: 'WH-0001', address: 'الفيوم' })] });
      expect(cells('المخزن الرئيسي')).toEqual(['المخزن الرئيسيWH-0001', 'رئيسي', 'عام', 'الفيوم', 'نشط']);
      expect(page.buttons()).not.toContain('مخزن جديد');
    });

    it('a failed load says so and is tried again', async () => {
      await open(VIEW, TAB);
      await failsThenLoads(WAREHOUSES, 'تعذّر تحميل المخازن.', STORES, 'مخزن سنورس');
    });

    it('shows one category, or the stopped ones too', async () => {
      await open(VIEW, TAB);
      await answer({ [WAREHOUSES]: STORES, [CATEGORIES]: [category('c2', 'عهد')] });
      const asked = () => http.match((r) => r.url === WAREHOUSES).map((r) => r.request.params.toString());
      await page.type(page.all<HTMLInputElement>('.hub__panel select')[0], 'c2');
      expect(asked()).toEqual(['includeInactive=false&categoryId=c2']);
      tick('عرض غير النشط أيضًا').click();
      await settle();
      expect(asked()).toEqual(['includeInactive=true&categoryId=c2']);
    });
  });

  describe('a warehouse\'s window', () => {
    const ID = 'w1';
    const EDIT = ['Inventory.Warehouses.View', 'Inventory.Warehouses.Update', 'Inventory.Warehouses.ChangeStatus'];
    const start = async (held: readonly string[], over: object = {}): Promise<void> => {
      await open(held, `/inventory/setup?tab=warehouses&open=${ID}`);
      await answer({ [WAREHOUSES]: [store(ID, 'المخزن الرئيسي', { code: 'WH-0001', requireReceiving: false, ...over })], [CATEGORIES]: [category('c1', 'عام')] });
    };
    const windowOf = () => reader(() => root().querySelector('[role="dialog"]')!, settle);

    it('says how a transfer into it is received, and changes it at once', async () => {
      await start(EDIT);
      const receiving = page.all<HTMLInputElement>('[role="dialog"] input[type="radio"]');
      expect(receiving.map((r) => [words(r.closest('label')), r.checked])).toEqual([['تُضاف إلى رصيده فور التحويل', true], ['تنتظر أن يؤكد استلامها', false]]);
      receiving[1].click();
      await settle();
      expect(http.expectOne((r) => r.method === 'PUT').request.body).toEqual({ requireReceiving: true });
    });

    it('a reader sees how, and changes nothing', async () => {
      await start(['Inventory.Warehouses.View'], { requireReceiving: true });
      expect(words(root().querySelector('[data-testid="warehouse-require-receiving"]'))).toBe('تنتظر أن يؤكد استلامها');
      expect(windowOf().all('input')).toEqual([]);
      expect(windowOf().buttons()).not.toContain('تعديل');
    });

    it('an edit that is not saved is asked about before the page is left', async () => {
      await start(EDIT);
      await windowOf().press('تعديل');
      await page.type(windowOf().field('الاسم'), 'المخزن الكبير');
      await asksBeforeLeaving();
    });
  });

  describe('«الفئات»', () => {
    const TAB = '/inventory/setup?tab=categories';
    const VIEW = ['Inventory.Warehouses.View'];
    const EDIT = [...VIEW, 'Inventory.Warehouses.Update'];
    const TWO = [
      category('c1', 'عام', { isGeneral: true, sortOrder: 1, warehouseCount: 3 }),
      category('c2', 'عهد', { outsideMainStock: true, sortOrder: 2, warehouseCount: 1, notes: 'للأجهزة' }),
    ];

    it('lists each category with its code, note, order, warehouses and what it is; a reader has no buttons', async () => {
      await open(VIEW, TAB);
      await answer({ [CATEGORIES]: TWO });
      expect(cells('عام')).toEqual(['عامWC-c1', '1', '3', 'الفئة العامة', 'نشطة']);
      expect(cells('عهد')).toEqual(['عهدWC-c2 · للأجهزة', '2', '1', 'خارج المخزون الرئيسي', 'نشطة']);
      expect([...buttonsOf('عام'), ...buttonsOf('عهد')]).toEqual([]);
      expect(page.buttons()).not.toContain('فئة جديدة');
    });

    it('the general category cannot be stopped; another is stopped from its row', async () => {
      await open(EDIT, TAB);
      await answer({ [CATEGORIES]: TWO });
      expect(buttonsOf('عام')).toEqual(['▲أعلى', '▼أسفل', 'تعديل']);
      expect(buttonsOf('عهد')).toEqual(['▲أعلى', '▼أسفل', 'تعديل', 'إلغاء التفعيل']);
      await page.press('إلغاء التفعيل');
      expect(http.expectOne(`${CATEGORIES}/c2/active`).request.body).toEqual({ isActive: false });
    });

    it('a row moves down by swapping the two orders', async () => {
      await open(EDIT, TAB);
      await answer({ [CATEGORIES]: TWO });
      await page.press('▼أسفل');
      expect(http.expectOne(`${CATEGORIES}/reorder`).request.body).toEqual([{ id: 'c1', sortOrder: 2 }, { id: 'c2', sortOrder: 1 }]);
    });

    it('a failed load says so and is tried again', async () => {
      await open(VIEW, TAB);
      await failsThenLoads(CATEGORIES, 'تعذّر تحميل الفئات.', TWO, 'عهد');
    });

    it('something typed in its window is asked about before the page is left', async () => {
      await open(EDIT, TAB);
      await answer({ [CATEGORIES]: TWO });
      await page.press('فئة جديدة');
      await page.type(page.field('اسم الفئة'), 'أثاث');
      await asksBeforeLeaving();
    });
  });

  describe('«الأقسام»', () => {
    const TAB = '/inventory/setup?tab=groups';
    const EDIT = ['Inventory.Categories.View', 'Inventory.Categories.Create', 'Inventory.Categories.Update'];
    const group = (id: string, nameAr: string, parentId: string | null, over: object = {}) => ({ id, code: `GRP-${id}`, nameAr, parentId, isActive: true, level: 1, pathAr: nameAr, sortOrder: 1, ...over });
    const TREE = [group('g1', 'أغذية', null), group('g2', 'بقوليات', 'g1'), group('g3', 'ملابس', null, { sortOrder: 2, isActive: false })];
    const names = (): string[] => page.all('.hub__panel [data-row-id] .ams-row__name').map(words);

    it('is a tree: a group stands over its own, and folds them away', async () => {
      await open(['Inventory.Categories.View'], TAB);
      await answer({ [GROUPS]: TREE });
      expect(names()).toEqual(['أغذية', 'بقوليات', 'ملابس']);
      expect(cells('بقوليات')[0]).toBe('بقولياتGRP-g2المستوى 2');
      await page.press('طيّ');
      expect(names()).toEqual(['أغذية', 'ملابس']);
      await page.press('توسيع');
      expect(names()).toEqual(['أغذية', 'بقوليات', 'ملابس']);
      expect(page.buttons()).not.toContain('قسم جديد');
    });

    it('a row takes a group under it, is edited and stopped; a stopped one takes none', async () => {
      await open(EDIT, TAB);
      await answer({ [GROUPS]: TREE });
      expect(buttonsOf('بقوليات')).toEqual(['▲أعلى', '▼أسفل', '+ قسم فرعي', 'تعديل', 'إلغاء التفعيل']);
      expect(buttonsOf('ملابس')).toEqual(['▲أعلى', '▼أسفل', 'تعديل', 'تفعيل']);
      [...row('بقوليات').querySelectorAll('button')].find((b) => words(b) === '+ قسم فرعي')!.click();
      await settle();
      expect((page.field('القسم الرئيسي') as unknown as HTMLSelectElement).value).toBe('g2');
      await page.type(page.field('الاسم بالعربية'), 'عدس');
      await page.press('حفظ');
      expect(http.expectOne({ method: 'POST', url: GROUPS }).request.body).toEqual({ nameAr: 'عدس', parentId: 'g2' });
    });

    it('a failed load says so and is tried again', async () => {
      await open(EDIT, TAB);
      await failsThenLoads(GROUPS, 'تعذّر تحميل الأقسام.', TREE, 'بقوليات');
    });

    it('something typed in its window is asked about before the page is left', async () => {
      await open(EDIT, TAB);
      await answer({ [GROUPS]: TREE });
      await page.press('قسم جديد');
      await page.type(page.field('الاسم بالعربية'), 'أثاث');
      await asksBeforeLeaving();
    });
  });

  describe('«السمات»', () => {
    const TAB = '/inventory/setup?tab=attributes';
    const EDIT = ['Inventory.ItemAttributes.View', 'Inventory.ItemAttributes.Create', 'Inventory.ItemAttributes.Update'];
    const value = (id: string, text: string, over: object = {}) => ({ id, value: text, code: id.toUpperCase(), sortOrder: 1, isActive: true, uomId: null, uomNameAr: null, ...over });
    const SIZE = { id: 'a1', code: 'ATT-0001', nameAr: 'الحجم', isActive: true, sortOrder: 1, isUnit: false, values: [value('v2', 'كبير', { sortOrder: 2 }), value('v1', 'صغير')] };
    const PACK = { id: 'a2', code: 'ATT-0002', nameAr: 'العبوة', isActive: true, sortOrder: 2, isUnit: true, values: [value('v3', 'كيس', { uomId: 'u1', uomNameAr: 'كيس كبير' })] };
    const attribute = (name: string): HTMLElement => page.all<HTMLElement>('.hub__panel ams-card').find((c) => words(c.querySelector('h2')) === name)!;

    it('is a card an attribute, with its values in their order; one of units names each value\'s unit', async () => {
      await open(['Inventory.ItemAttributes.View'], TAB);
      await answer({ [ATTRIBUTES]: [SIZE, PACK] });
      expect(page.all('.hub__panel ams-card h2').map(words)).toEqual(['الحجم', 'العبوة']);
      expect([...attribute('الحجم').querySelectorAll('[data-row-id]')].map((r) => [...r.children].map(words))).toEqual([['صغير', 'V1', '1', 'نشطة'], ['كبير', 'V2', '2', 'نشطة']]);
      expect(cells('كيس')).toEqual(['كيس', 'V3', 'كيس كبير', '1', 'نشطة']);
      expect(words(attribute('العبوة'))).toContain('سمة وحدة قياس');
      expect(page.all('.hub__panel ams-card button')).toEqual([]);
    });

    it('a value is added to its attribute, in the window at its next order', async () => {
      await open(EDIT, TAB);
      await answer({ [ATTRIBUTES]: [SIZE, PACK] });
      [...attribute('الحجم').querySelectorAll('button')].find((b) => words(b) === '+ قيمة')!.click();
      await settle();
      await page.type(page.field('القيمة'), 'وسط');
      await page.type(page.field('الرمز'), 'M');
      await page.press('حفظ');
      expect(http.expectOne({ method: 'POST', url: `${ATTRIBUTES}/a1/values` }).request.body).toMatchObject({ value: 'وسط', code: 'M', sortOrder: 3 });
    });

    it('a failed load says so and is tried again', async () => {
      await open(EDIT, TAB);
      await failsThenLoads(ATTRIBUTES, 'تعذّر تحميل السمات.', [SIZE], 'الحجم');
    });

    it('something typed in its window is asked about before the page is left', async () => {
      await open(EDIT, TAB);
      await answer({ [ATTRIBUTES]: [SIZE] });
      await page.press('سمة جديدة');
      await page.type(page.field('اسم السمة'), 'اللون');
      await asksBeforeLeaving();
    });
  });

  describe('«الوحدات والتحويل»', () => {
    const TAB = '/inventory/setup?tab=uoms';
    const EDIT = ['Inventory.Units.View', 'Inventory.Units.Create', 'Inventory.Units.Update'];
    const unit = (id: string, nameAr: string, over: object = {}) => ({ id, code: `UOM-${id}`, nameAr, symbol: null, allowsFractions: false, isActive: true, sortOrder: 1, ...over });
    const UNITS = [unit('u1', 'كيلو', { symbol: 'كجم', allowsFractions: true }), unit('u2', 'شوال', { sortOrder: 2 })];
    const CONVERSION = { id: 'x1', fromUomId: 'u2', toUomId: 'u1', factor: 50 };
    const start = async (held: readonly string[]): Promise<void> => {
      await open(held, TAB);
      await answer({ [UOMS]: UNITS, [CONVERSIONS]: [CONVERSION] });
    };

    it('lists the units, and the conversions as «كل 1 شوال يساوي 50 كيلو» with the way back', async () => {
      await start(['Inventory.Units.View']);
      expect(cells('كيلوUOM-u1')).toEqual(['كيلوUOM-u1 · كجم', 'تقبل الكسور', '1', 'نشطة']);
      expect(cells('شوالUOM-u2')).toEqual(['شوالUOM-u2', 'أعداد صحيحة فقط', '2', 'نشطة']);
      expect(cells('يساوي')).toEqual(['كل 1 شوال', 'يساوي 50', 'كيلو', '1 كيلو = 0.02 شوال']);
      expect(page.all('.hub__panel ams-table button')).toEqual([]);
    });

    it('a unit is stopped from its row, a conversion is deleted after a question', async () => {
      await start(EDIT);
      expect(buttonsOf('شوالUOM-u2')).toEqual(['▲أعلى', '▼أسفل', 'تعديل', 'إلغاء التفعيل']);
      [...row('يساوي').querySelectorAll('button')].find((b) => words(b) === 'حذف')!.click();
      await settle();
      http.expectNone((r) => r.method === 'DELETE');
      await reader(() => root().querySelector('[role="dialog"]')!, settle).press('حذف');
      http.expectOne({ method: 'DELETE', url: `${CONVERSIONS}/x1` });
    });

    it('a list that fails says so in its own card, and the other one stays', async () => {
      await open(EDIT, TAB);
      await answer({ [UOMS]: UNITS });
      await failsThenLoads(CONVERSIONS, 'تعذّر تحميل التحويلات.', [CONVERSION], 'يساوي');
      expect(cells('كيلوUOM-u1')).toHaveLength(5);
    });

    it('something typed in a window is asked about before the page is left: a unit, then a conversion', async () => {
      await start(EDIT);
      await page.press('وحدة جديدة');
      await page.type(page.field('الاسم بالعربية'), 'لتر');
      await asksBeforeLeaving();
      TestBed.resetTestingModule();
      await start(EDIT);
      await page.press('+ تحويل');
      await page.type(page.field('المعامل'), '12');
      await asksBeforeLeaving();
    });
  });

  describe('«أنواع الموردين»', () => {
    const TAB = '/inventory/setup?tab=supplier-types';
    const VIEW = ['Inventory.Suppliers.View'];
    const EDIT = [...VIEW, 'Inventory.Suppliers.Update'];
    const type = (id: string, nameAr: string, over: object = {}) => ({ id, code: `T-${id}`, nameAr, isActive: true, sortOrder: 1, supplierCount: 2, allowedFor: [], ...over });
    const LIST = [type('t1', 'مورد', { allowedFor: ['Purchase'] }), type('t2', 'متبرع', { sortOrder: 2, supplierCount: 0 })];
    const RULES = [{ feature: 'Purchase', nameAr: 'الشراء', supplierTypeIds: ['t1'] }, { feature: 'Sponsorship', nameAr: 'الكفالة', supplierTypeIds: ['t2'] }];
    const start = async (held: readonly string[]): Promise<void> => {
      await open(held, TAB);
      await answer({ [TYPES]: LIST, [TYPE_RULES]: RULES });
    };
    const rule = (name: string): HTMLElement => page.all<HTMLElement>('[data-testid="stype-rule"]').find((r) => words(r.querySelector('legend')) === name)!;
    const pick = async (name: string, kind: string): Promise<void> => {
      [...rule(name).querySelectorAll('label')].find((l) => words(l) === kind)!.querySelector('input')!.click();
      await settle();
    };

    it('lists the types with their suppliers and where each is accepted; a reader changes nothing', async () => {
      await start(VIEW);
      expect(cells('موردT-t1')).toEqual(['موردT-t1', '1', '2', 'الشراء', 'نشط']);
      expect(cells('متبرعT-t2')).toEqual(['متبرعT-t2', '2', '0', '—', 'نشط']);
      expect(page.all('.hub__panel ams-card button')).toEqual([]);
      expect(page.all<HTMLInputElement>('[data-testid="stype-rule"] input').every((i) => i.disabled)).toBe(true);
    });

    it('a rule is saved by its own button, which comes when it is changed', async () => {
      await start(EDIT);
      expect(rule('الشراء').querySelector('button')).toBeNull();
      await pick('الشراء', 'متبرع');
      await reader(() => rule('الشراء'), settle).press('حفظ');
      expect(http.expectOne({ method: 'PUT', url: `${TYPE_RULES}/Purchase` }).request.body).toEqual({ supplierTypeIds: ['t1', 't2'] });
    });

    it('saving one rule keeps what was changed in another', async () => {
      await start(EDIT);
      await pick('الشراء', 'متبرع');
      await pick('الكفالة', 'مورد');
      await reader(() => rule('الشراء'), settle).press('حفظ');
      http.expectOne({ method: 'PUT', url: `${TYPE_RULES}/Purchase` }).flush(null);
      await answer({ [TYPE_RULES]: [{ ...RULES[0], supplierTypeIds: ['t1', 't2'] }, RULES[1]], [TYPES]: LIST });
      expect(rule('الشراء').querySelector('button')).toBeNull();
      expect([...rule('الكفالة').querySelectorAll('input')].map((i) => i.checked)).toEqual([true, true]);
    });

    it('a list that fails says so in its own card, and is tried again', async () => {
      await open(VIEW, TAB);
      await answer({ [TYPE_RULES]: RULES });
      await failsThenLoads(TYPES, 'تعذّر تحميل الأنواع.', LIST, 'متبرعT-t2');
    });

    it('a rule that was changed and not saved is asked about before the page is left; so is something typed in the window', async () => {
      await start(EDIT);
      await pick('الشراء', 'متبرع');
      await asksBeforeLeaving();
      TestBed.resetTestingModule();
      await start(EDIT);
      await page.press('نوع جديد');
      await page.type(page.field('اسم النوع'), 'مصنع');
      await asksBeforeLeaving();
    });
  });

  describe('the settings', () => {
    const start = async (held: readonly string[] = MANAGER, over: Readonly<Record<string, string>> = {}): Promise<void> => {
      await open(held, '/inventory/setup?tab=settings');
      await answer({ [SETTINGS]: saved(over) });
      await answer({ [WAREHOUSES]: STORES, [CHECK]: [] }); // the cards ask for these once they are on screen
    };
    const card = (heading: string): HTMLElement => page.all<HTMLElement>('.hub__panel ams-card').find((c) => words(c.querySelector('h2')) === heading)!;
    /** The one open save: what it sends, answered as saved. */
    const put = async (key: string, value: string): Promise<void> => {
      const call = http.expectOne((r) => r.method === 'PUT');
      expect([call.request.url, call.request.body]).toEqual([`${SETTINGS}/${key}`, { value }]);
      call.flush(null);
      await settle();
    };
    const inCard = (heading: string) => reader(() => card(heading), settle);

    it('are the cards «المخزون», «الإعارة», «مطابقة الأرصدة» and a small «المطبخ»', async () => {
      await start();
      expect(page.all('.hub__panel ams-card h2').map(words)).toEqual(['المخزون', 'الإعارة', 'مطابقة الأرصدة', 'المطبخ']);
    });

    it('«الإعارة» shows the period, the two day limits and whether the pledge is required', async () => {
      await start(MANAGER, { 'Lending.PledgeRequired': 'True' });
      const lending = inCard('الإعارة');
      expect(lending.field('المدة المعتادة (يوم)').value).toBe('90');
      expect(lending.field('«قرب الموعد» قبل (يوم)').value).toBe('7');
      expect(lending.field('«مفتوحة منذ مدة طويلة» بعد (يوم)').value).toBe('180');
      expect(tick('الإقرار الموقّع مطلوب قبل التسليم').checked).toBe(true);
    });

    it('«المخزون» shows the default warehouse by its name and the proof of receipt; the approval limit and the check of «حد الطلب» are gone, also with an API that still has it', async () => {
      await start(MANAGER, { 'Inventory.DefaultWarehouseId': 'w2', 'Inventory.LowStockCheckIntervalMinutes': '60' });
      const stock = inCard('المخزون');
      const warehouse = stock.field('المخزن الافتراضي للاحتياجات') as unknown as HTMLSelectElement;
      expect([...warehouse.options].map(words)).toEqual(['بدون (الأكثر رصيدًا)', 'المخزن الرئيسي', 'مخزن سنورس']);
      expect(words(warehouse.selectedOptions[0])).toBe('مخزن سنورس');
      expect(tick('إثبات الاستلام مطلوب قبل الصرف لأسرة').checked).toBe(false);
      expect(words(root().querySelector('.hub__panel'))).not.toMatch(/حد اعتماد التسويات|الحد الأدنى|إعداد آخر|فحص حد الطلب/);
    });

    it('«المطبخ» shows what a meal should cost, and nothing when no target is set', async () => {
      await start();
      expect(inCard('المطبخ').field('تكلفة الوجبة المستهدفة (ج.م)').value).toBe('');
    });

    it('a card saves by its one button only what was changed in it, and says so', async () => {
      await start();
      const lending = inCard('الإعارة');
      expect(page.all('[data-testid="settings-save"]').map(words)).toEqual(['حفظ إعدادات المخزون', 'حفظ إعدادات الإعارة', 'حفظ إعدادات المطبخ']);
      await page.type(lending.field('المدة المعتادة (يوم)'), '60');
      tick('الإقرار الموقّع مطلوب قبل التسليم').click();
      await settle();
      await lending.press('حفظ إعدادات الإعارة');
      await put('Lending.DefaultPeriodDays', '60');
      await put('Lending.PledgeRequired', 'True');
      http.expectNone((r) => r.method === 'PUT');
      expect(words(lending.byId('settings-saved'))).toBe('تم الحفظ');
      expect(lending.field('المدة المعتادة (يوم)').value).toBe('60');
    });

    it.each([
      ['المخزون', 'المخزن الافتراضي للاحتياجات', 'w1', 'Inventory.DefaultWarehouseId', 'w1'],
      ['المخزون', 'المخزن الافتراضي للاحتياجات', '', 'Inventory.DefaultWarehouseId', '(none)'],
      ['المطبخ', 'تكلفة الوجبة المستهدفة (ج.م)', '32.5', 'Kitchen.MealCostTarget', '32.5'],
      ['المطبخ', 'تكلفة الوجبة المستهدفة (ج.م)', '', 'Kitchen.MealCostTarget', '(none)'],
    ])('«%s»: «%s» set to «%s» is sent as %s = %s', async (heading, label, typed, key, sent) => {
      await start(MANAGER, { 'Inventory.DefaultWarehouseId': 'w2', 'Kitchen.MealCostTarget': '30' });
      const one = inCard(heading);
      await page.type(one.field(label), typed);
      await one.press(`حفظ إعدادات ${heading}`);
      await put(key, sent);
      expect(words(one.byId('settings-saved'))).toBe('تم الحفظ');
    });

    const said = (heading: string): string => words(card(heading).querySelector('[role="alert"]'));

    it.each([
      ['الإعارة', 'المدة المعتادة (يوم)', '0', 'المدة المعتادة (يوم): عدد صحيح من 1 إلى 3650.'],
      ['الإعارة', 'المدة المعتادة (يوم)', '', 'المدة المعتادة (يوم): عدد صحيح من 1 إلى 3650.'],
      ['المطبخ', 'تكلفة الوجبة المستهدفة (ج.م)', '-1', 'تكلفة الوجبة المستهدفة (ج.م): مبلغ من 0 إلى 1,000,000,000، بخانتين عشريتين على الأكثر.'],
    ])('«%s»: «%s» of «%s» is refused in its card before anything is sent', async (heading, label, typed, why) => {
      await start();
      const one = inCard(heading);
      await page.type(one.field(label), typed);
      await one.press(`حفظ إعدادات ${heading}`);
      http.expectNone((r) => r.method === 'PUT');
      expect(said(heading)).toBe(why);
    });

    it('a refusal shows the server\'s sentence in its card; what was saved before it stays saved, the rest stays typed', async () => {
      await start();
      const lending = inCard('الإعارة');
      await page.type(lending.field('المدة المعتادة (يوم)'), '60');
      await page.type(lending.field('«قرب الموعد» قبل (يوم)'), '14');
      await lending.press('حفظ إعدادات الإعارة');
      await put('Lending.DefaultPeriodDays', '60');
      const { body, options } = refusal('Setting.InvalidValue', 'هذه القيمة غير صالحة لهذا الإعداد.');
      http.expectOne({ method: 'PUT', url: `${SETTINGS}/Lending.DueSoonDays` }).flush(body, options);
      await settle();
      expect(said('الإعارة')).toBe('هذه القيمة غير صالحة لهذا الإعداد.');
      expect(said('المخزون')).toBe('');
      expect(lending.field('«قرب الموعد» قبل (يوم)').value).toBe('14');
      // Trying again sends only what is left.
      await lending.press('حفظ إعدادات الإعارة');
      await put('Lending.DueSoonDays', '14');
      expect(words(lending.byId('settings-saved'))).toBe('تم الحفظ');
    });

    it('a default warehouse that was stopped since still shows by its name', async () => {
      await open(MANAGER, '/inventory/setup?tab=settings');
      await answer({ [SETTINGS]: saved({ 'Inventory.DefaultWarehouseId': 'w3' }) });
      await answer({ [WAREHOUSES]: [...STORES, store('w3', 'مخزن قديم', { isActive: false })] });
      const box = inCard('المخزون').field('المخزن الافتراضي للاحتياجات') as unknown as HTMLSelectElement;
      expect(words(box.selectedOptions[0])).toBe('مخزن قديم (غير نشط)');
    });

    it('a failed load says so and is tried again', async () => {
      await open(MANAGER, '/inventory/setup?tab=settings');
      http.expectOne(SETTINGS).flush('', { status: 500, statusText: 'x' });
      await settle();
      expect(words(root().querySelector('.hub__panel'))).toContain('تعذّر تحميل الإعدادات.');
      await page.press('إعادة المحاولة');
      await answer({ [SETTINGS]: saved({}) });
      expect(card('الإعارة')).toBeDefined();
    });

    it('leaving with something unsaved asks first; staying keeps it, leaving goes on', async () => {
      await start();
      await page.type(inCard('الإعارة').field('المدة المعتادة (يوم)'), '60');
      await page.press('الفئات');
      expect(url()).toBe('/inventory/setup?tab=settings');
      expect(words(root().querySelector('[role="dialog"] h2'))).toBe('تغييرات لم تُحفظ');
      await page.press('متابعة التعديل');
      expect(inCard('الإعارة').field('المدة المعتادة (يوم)').value).toBe('60');
      await page.press('الفئات');
      await page.press('تجاهل التغييرات');
      expect(url()).toBe('/inventory/setup?tab=categories');
    });

    describe('«مطابقة الأرصدة»', () => {
      const check = async (body: unknown, held: readonly string[] = MANAGER): Promise<void> => {
        await open(held, '/inventory/setup?tab=settings');
        await answer({ [SETTINGS]: saved({}) });
        await answer({ [CHECK]: body, [WAREHOUSES]: STORES, [ITEMS]: [{ id: 'i1', code: 'WCH-01', nameAr: 'كرسي متحرك', kind: 'Stock', isActive: true }] });
        await answer({ [WAREHOUSES]: STORES, [ITEMS]: [{ id: 'i1', code: 'WCH-01', nameAr: 'كرسي متحرك', kind: 'Stock', isActive: true }] });
      };

      it('says when every balance equals the devices, and has nothing to save', async () => {
        await check([]);
        expect(words(card('مطابقة الأرصدة'))).toContain('عدد الأجهزة يطابق الرصيد في كل المخازن.');
        expect(inCard('مطابقة الأرصدة').buttons()).toEqual([]);
      });

      it('lists where they differ: the item, the warehouse, the balance and the devices', async () => {
        await check([{ itemId: 'i1', itemCode: 'WCH-01', warehouseId: 'w2', balance: 5, units: 4 }]);
        const row = card('مطابقة الأرصدة').querySelector('tbody tr')!;
        expect([...row.children].map(words)).toEqual(['كرسي متحركWCH-01', 'مخزن سنورس', '5', '4']);
        expect(row.querySelector('a')!.getAttribute('href')).toBe('/inventory/items/i1?section=lending');
      });

      it('is not there, and not asked for, without the right to see balances', async () => {
        await check([], ['Inventory.Settings.Manage']);
        expect(page.all('.hub__panel ams-card h2').map(words)).toEqual(['المخزون', 'الإعارة', 'المطبخ']);
        http.expectNone(CHECK);
      });

      it('a failed check says so and is tried again', async () => {
        await open(MANAGER, '/inventory/setup?tab=settings');
        await answer({ [SETTINGS]: saved({}) });
        http.expectOne(CHECK).flush('', { status: 500, statusText: 'x' });
        await settle();
        await inCard('مطابقة الأرصدة').press('إعادة المحاولة');
        await answer({ [CHECK]: [] });
        expect(words(card('مطابقة الأرصدة'))).toContain('يطابق الرصيد');
      });
    });

    it('nothing is asked when nothing was changed', async () => {
      await start();
      await page.type(inCard('الإعارة').field('المدة المعتادة (يوم)'), '30');
      await page.type(inCard('الإعارة').field('المدة المعتادة (يوم)'), '90');
      await page.press('الفئات');
      expect(url()).toBe('/inventory/setup?tab=categories');
    });
  });
});
