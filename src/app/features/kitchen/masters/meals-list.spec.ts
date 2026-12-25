import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MealSummary } from '@data/kitchen/models/kv2.model';
import { reader, refusal, screen, words } from '../meals-out/hand-out.fixture';
import { CATEGORIES, COOK, CREATE, meal, mealDetail, MEAL_ID, mealProviders, MEALS, MANAGER, recipe, V1, V2, version, VERSIONS, VIEW } from './meal.fixture';
import { MealsList } from './meals-list';

const RICE = meal();
const LENTILS = meal({ id: 'm2', code: 'MEAL_0002', nameAr: 'عدس بالخضار', categoryId: 'c2', categoryNameAr: 'شوربات', shelfLife: 2, shelfLifeUnit: 'Days', currentVersionId: V1, currentVersionCode: 'RCP_0001' });
const PASTA = meal({ id: 'm3', code: 'MEAL_0003', nameAr: 'مكرونة', categoryId: null, categoryNameAr: null, currentVersionId: null, currentVersionCode: null, versionCount: 0 });
const PUDDING = meal({ id: 'm4', code: 'MEAL_0004', nameAr: 'أرز بلبن', isActive: false, currentVersionId: null, currentVersionCode: null, versionCount: 0 });

describe('MealsList: «الوجبات والوصفات»', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;
  const root = (): HTMLElement => harness.routeNativeElement!;
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    harness.detectChanges();
  };
  const page = reader(root, settle);
  const url = (): string => TestBed.inject(Router).url;
  const readMeals = () => http.expectOne((r) => r.method === 'GET' && r.url === MEALS);
  const names = (): string[] => page.all('[data-row-id]').map((r) => words(r.querySelector('strong')));
  /** A row's cells by their column. */
  const cells = (id: string): string[] => [...root().querySelectorAll(`[data-row-id="${id}"] td`)].map(words);
  const costReads = () => http.match((r) => r.method === 'GET' && r.url.startsWith(`${VERSIONS}/`));

  beforeEach(() => {
    localStorage.clear();
    screen();
  });
  afterEach(() => {
    screen(); // the next file on this worker is not on a phone
    TestBed.resetTestingModule();
  });

  async function start(held: readonly string[], query = ''): Promise<void> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'x', component: MealsList }]), ...mealProviders(held)] });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create(`/x${query}`);
    await settle();
    http.match(CATEGORIES + '?includeInactive=true').forEach((r) => r.flush([{ id: 'c1', nameAr: 'وجبات رئيسية', isActive: true }, { id: 'c2', nameAr: 'شوربات', isActive: true }]));
  }
  async function open(held: readonly string[], query = '', shown: readonly MealSummary[] = [RICE, LENTILS, PASTA, PUDDING]): Promise<void> {
    await start(held, query);
    readMeals().flush(shown);
    await settle();
  }

  it('opens on the active meals; the stopped ones and all are one press away', async () => {
    await open(COOK);
    expect(page.all('.ams-list__pick').map(words)).toEqual(['نشطة 3', 'موقوفة 1', 'الكل 4']);
    expect(names()).toEqual(['أرز بالدجاج', 'عدس بالخضار', 'مكرونة']);
    await page.press('موقوفة 1');
    expect(names()).toEqual(['أرز بلبن']);
    await page.press('الكل 4');
    expect(names()).toHaveLength(4);
  });

  it('shows the category, the current version, the cost of a serving, the shelf life and the status', async () => {
    await open(MANAGER);
    const reads = costReads();
    expect(reads.map((r) => r.request.url).sort()).toEqual([`${VERSIONS}/${V1}`, `${VERSIONS}/${V2}`]);
    reads.find((r) => r.request.url.endsWith(V2))!.flush(recipe());
    reads.find((r) => r.request.url.endsWith(V1))!.flush(recipe(version({ id: V1 }), [], { costPerServing: 7.5, unpricedCount: 1 }));
    await settle();
    expect(page.all('thead th').map(words)).toEqual(['الوجبة', 'التصنيف', 'الوصفة الحالية', 'تكلفة الحصة', 'تصلح', 'الحالة']);
    expect(cells(MEAL_ID)).toEqual(['أرز بالدجاجMEAL_0001', 'وجبات رئيسية', 'RCP_0002', '18.60 ج.م.', '24 ساعة', 'نشطة']);
    expect(cells('m2')).toEqual(['عدس بالخضارMEAL_0002', 'شوربات', 'RCP_0001', '7.50 ج.م.بلا سعر: 1', '2 يوم', 'نشطة']);
    expect(cells('m3')).toEqual(['مكرونةMEAL_0003', '—', 'بلا وصفة', '—', '24 ساعة', 'نشطة']);
  });

  it('a cost is «—» without the permission to see costs, and is not asked for', async () => {
    await open(COOK);
    expect(costReads()).toEqual([]);
    expect(cells(MEAL_ID)[3]).toBe('—');
  });

  it('a cost that could not be read is «—», and searching does not ask for the others again', async () => {
    await open(MANAGER);
    const reads = costReads();
    reads.find((r) => r.request.url.endsWith(V2))!.flush(recipe());
    reads.find((r) => r.request.url.endsWith(V1))!.flush(null, { status: 500, statusText: 'x' });
    await settle();
    expect([cells(MEAL_ID)[3], cells('m2')[3]]).toEqual(['18.60 ج.م.', '—']);
    await page.type(root().querySelector<HTMLInputElement>('input[type="search"]')!, 'دجاج');
    expect(names()).toEqual(['أرز بالدجاج']);
    expect(costReads()).toEqual([]);
  });

  it('finds a meal by its name, code or category', async () => {
    await open(COOK);
    const search = root().querySelector<HTMLInputElement>('input[type="search"]')!;
    for (const [typed, found] of [['عدس', 'عدس بالخضار'], ['meal_0003', 'مكرونة'], ['شوربات', 'عدس بالخضار']]) {
      await page.type(search, typed);
      expect(names()).toEqual([found]);
    }
    await page.type(search, 'لا يوجد');
    expect(words(root())).toContain('لا توجد وجبة بهذا البحث.');
  });

  it('«تصفية» narrows by category and by having a recipe, and the counts follow', async () => {
    await open(COOK);
    await page.press('تصفية');
    await page.type(page.field('الوصفة'), 'without');
    expect(names()).toEqual(['مكرونة']);
    expect(page.all('.ams-list__pick').map(words)).toEqual(['نشطة 1', 'موقوفة 1', 'الكل 2']);
    await page.type(page.field('الوصفة'), '');
    await page.type(page.field('التصنيف'), 'c2');
    expect(names()).toEqual(['عدس بالخضار']);
  });

  it('a row opens the meal\'s window at its address, and closing it leaves the list\'s', async () => {
    await open(COOK);
    root().querySelector<HTMLElement>(`[data-row-id="${MEAL_ID}"]`)!.click();
    await settle();
    expect(url()).toBe(`/x?open=${MEAL_ID}`);
    http.expectOne(`${MEALS}/${MEAL_ID}`).flush(mealDetail());
    await settle();
    expect(words(root().querySelector('[role="dialog"] h2'))).toBe('أرز بالدجاج');
    // Its recipe is still being read: that keeps nobody in the window.
    root().querySelector<HTMLButtonElement>('[data-testid="drawer-close"]')!.click();
    await settle();
    expect(url()).toBe('/x');
  });

  it('what is done in the window shows in the list, the cost too', async () => {
    await open(MANAGER, `?open=${MEAL_ID}`, [RICE]);
    http.expectOne(`${MEALS}/${MEAL_ID}`).flush(mealDetail());
    await settle();
    costReads().forEach((r) => r.flush(recipe()));
    await settle();
    expect(cells(MEAL_ID)[3]).toBe('18.60 ج.م.');
    await page.press('إيقاف الوجبة');
    http.expectOne({ method: 'PUT', url: `${MEALS}/${MEAL_ID}/active` }).flush(null);
    await settle();
    readMeals().flush([RICE]);
    await settle();
    costReads().forEach((r) => r.flush(recipe(version(), [], { costPerServing: 20 })));
    await settle();
    expect(cells(MEAL_ID)[3]).toBe('20.00 ج.م.');
  });

  it('a new meal asks for its data, then opens its window, where the recipe is added', async () => {
    await open(MANAGER, '?new=1', []);
    expect(url()).toBe('/x');
    await page.press('إنشاء الوجبة');
    expect(words(page.byId('kmeal-create'))).toContain('الاسم والوحدة ومدة الصلاحية');
    http.expectNone({ method: 'POST', url: MEALS });
    await page.type(page.field('اسم الوجبة'), ' كشري ');
    await page.type(page.field('مدة الصلاحية'), '36');
    await page.press('إنشاء الوجبة');
    const post = http.expectOne({ method: 'POST', url: MEALS });
    expect(post.request.body).toEqual({ nameAr: 'كشري', unitLabel: 'حصة', shelfLife: 36, shelfLifeUnit: 'Hours', categoryId: null, description: null });
    post.flush({ id: 'm9' });
    await settle();
    readMeals().flush([meal({ id: 'm9', nameAr: 'كشري', currentVersionId: null, currentVersionCode: null })]);
    http.expectOne(`${MEALS}/m9`).flush(mealDetail([], { id: 'm9', nameAr: 'كشري' }));
    await settle();
    expect(url()).toBe('/x?open=m9');
    expect(page.byId('kmeal-create')).toBeNull();
    expect(page.buttons()).toContain('إضافة وصفة');
  });

  it('a refused new meal keeps what was typed and says why', async () => {
    await open(MANAGER, '?new=1', []);
    await page.type(page.field('اسم الوجبة'), 'كشري');
    await page.type(page.field('مدة الصلاحية'), '36');
    await page.press('إنشاء الوجبة');
    const why = refusal('Master.NameTaken', 'الاسم مستخدم من قبل.');
    http.expectOne({ method: 'POST', url: MEALS }).flush(why.body, why.options);
    await settle();
    expect(words(page.byId('kmeal-create'))).toContain('الاسم مستخدم من قبل.');
    expect(page.field('اسم الوجبة').value).toBe('كشري');
  });

  it('no answer to a new meal: it may have been made, so this is said and the list is read again', async () => {
    await open(MANAGER, '?new=1', []);
    await page.type(page.field('اسم الوجبة'), 'كشري');
    await page.type(page.field('مدة الصلاحية'), '36');
    await page.press('إنشاء الوجبة');
    http.expectOne({ method: 'POST', url: MEALS }).error(new ProgressEvent('error'));
    await settle();
    expect(words(page.byId('kmeal-create'))).toContain('انقطع الاتصال قبل وصول الرد، وقد يكون سجل الوجبة أُنشئ. راجع قائمة الوجبات قبل المحاولة مرة أخرى.');
    readMeals();
    expect(page.field('اسم الوجبة').value).toBe('كشري');
  });

  it('only who may create sees «وجبة جديدة», and `?new=1` opens nothing for the others', async () => {
    await open([VIEW], '?new=1');
    expect(page.buttons()).not.toContain('وجبة جديدة');
    expect(page.all('[role="dialog"]')).toEqual([]);
    await open([VIEW, CREATE]);
    expect(page.buttons()).toContain('وجبة جديدة');
  });

  it('says so when the read failed, and tries again', async () => {
    await start(COOK);
    readMeals().flush(null, { status: 500, statusText: 'x' });
    await settle();
    await page.press('إعادة المحاولة');
    readMeals().flush([RICE]);
    await settle();
    expect(names()).toEqual(['أرز بالدجاج']);
  });

  it('on a phone each meal is a card', async () => {
    screen(true);
    await open(COOK);
    expect(page.all('table')).toEqual([]);
    expect(names()).toEqual(['أرز بالدجاج', 'عدس بالخضار', 'مكرونة']);
  });
});
