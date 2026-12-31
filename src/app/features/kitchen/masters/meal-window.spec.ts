import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TypedWork } from '@ui/overlay/typed-work';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { refusal, screen, words } from '../meals-out/hand-out.fixture';
import {
  CATEGORIES, CHANGE_STATUS, COOK, COSTING, DELETE, draft, ingredient, MANAGER, meal, mealDetail, MEAL_ID, MEALS, recipe, recipeWithoutCost, UPDATE, V1, V2, V3, version, VERSIONS, VIEW,
} from './meal.fixture';
import { mealScreens, OF_DRAFT, ONE, THREE } from './meal-screens.fixture';

const GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

describe('the meal: its window and its page', () => {
  const t = mealScreens();
  const { root, settle, go, answer, open, openDraft, page, url } = t;

  beforeEach(() => {
    localStorage.clear();
    screen();
  });
  afterEach(() => TestBed.resetTestingModule());

  const rowsOf = (id: string, selector: string): string[][] => [...page.byId(id)!.querySelectorAll(selector)].map((tr) => [...tr.children].map(words));
  const table = (): string[][] => rowsOf('recipe-rows', 'tbody tr');
  const facts = (id: string): Record<string, string> =>
    Object.fromEntries([...page.byId(id)!.querySelectorAll('dt')].map((dt) => [words(dt), words(dt.nextElementSibling)]));
  const versions = (): string[] => page.all('[data-segment]').map((b) => (b.classList.contains('is-on') ? '● ' : '') + words(b));
  /** The buttons that change something. */
  const CHANGES = ['حفظ الوصفة', 'نسخة جديدة', 'إضافة وصفة', 'جعلها الحالية', 'تجميد', 'حذف النسخة', 'تعديل البيانات', 'إيقاف الوجبة', 'تفعيل الوجبة', 'حذف الوجبة'];
  const offered = (): string[] => page.buttons().filter((b) => CHANGES.includes(b)).sort();
  const sorted = (...labels: string[]): string[] => labels.sort();

  const qty = (nth: number): HTMLInputElement => page.field('الكمية للحصة (كجم)', nth);

  // ─── reading ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  it('shows the current version first, its items and its cost, and names everything', async () => {
    await open(MANAGER, THREE());
    expect(versions()).toEqual(['النسخة 3', '● النسخة 2 (الحالية)', 'النسخة 1']);
    expect(table()).toEqual([
      ['أرز أبيض', '0.12 كجم', '12 كجم', '3.60 ج.م. متوسط مخزن المطبخ'],
      ['دجاج', '0.15 كجم', '15 كجم', '15.00 ج.م. متوسط مخزن المطبخ'],
    ]);
    expect(facts('recipe-cost')).toEqual({ 'تكلفة الحصة': '18.60 ج.م.' });
    expect(facts('meal-facts')).toEqual({ التصنيف: 'وجبات رئيسية', الوحدة: 'علبة', تصلح: '24 ساعة', الوصف: '—' });
    expect(words(root())).not.toMatch(GUID);
  });

  it('a recipe per batch shows both quantities and the cost of the batch, and says what has no price', async () => {
    const v = version({ mode: 'PerBatch', yieldServings: 50 });
    const row = ingredient({ qty: 6, stockQty: 6, perServingStockQty: 0.12, costPerServing: null, priceSource: 'None' });
    await open(MANAGER, mealDetail([v]), recipe(v, [row], { costPerServing: null, costPerBatch: null, unpricedCount: 1 }));
    expect(words(page.byId('recipe'))).toContain('لكل دفعة من 50 حصة');
    expect(table()).toEqual([['أرز أبيض', '6 كجم', '0.12 كجم', '12 كجم', 'بلا سعر']]);
    expect(facts('recipe-cost')).toEqual({ 'تكلفة الحصة': '— بلا سعر: 1', 'تكلفة الدفعة': '—' });
  });

  it('the cook reads the recipe: no button changes anything, and every cost is «—»', async () => {
    await open(COOK, THREE(), recipeWithoutCost());
    expect(offered()).toEqual([]);
    expect(table().map((r) => r.at(-1))).toEqual(['—', '—']);
    expect(facts('recipe-cost')).toEqual({ 'تكلفة الحصة': '—' });
    await page.press('النسخة 3');
    await answer(null, recipeWithoutCost(draft()));
    expect(offered()).toEqual([]);
    expect(page.byId('recipe')!.querySelector('input, select, textarea')).toBeNull();
  });

  it('picking a version shows it and puts it in the address', async () => {
    await open(COOK, THREE(), recipeWithoutCost());
    await page.press('النسخة 1');
    await answer(null, recipeWithoutCost(version({ id: V1, version: 1, isCurrent: false })));
    expect(versions()[2]).toBe('● النسخة 1');
    expect(url()).toBe(`/kitchen/masters/meals/${MEAL_ID}?version=${V1}`);
  });

  it('a version that is not the current one says which one new lines take', async () => {
    await openDraft();
    expect(words(page.byId('recipe'))).toContain('البنود الجديدة تأخذ النسخة 2');
  });

  // ─── who may do what ───────────────────────────────────────────────────────────────────────────────────────────────────
  it('each button needs the permission of its own call', async () => {
    const offers = async (held: readonly string[]): Promise<string[]> => {
      await openDraft([VIEW, ...held]);
      return offered();
    };
    expect(await offers([UPDATE])).toEqual(sorted('حفظ الوصفة', 'نسخة جديدة', 'جعلها الحالية', 'تجميد', 'تعديل البيانات'));
    expect(await offers([CHANGE_STATUS])).toEqual(['إيقاف الوجبة']);
    expect(await offers([DELETE])).toEqual(sorted('حذف النسخة', 'حذف الوجبة'));
    expect(await offers([COSTING])).toEqual([]);
  });

  // ─── a frozen version ──────────────────────────────────────────────────────────────────────────────────────────────────
  it('a frozen version cannot be edited: it says why and offers «نسخة جديدة», which copies it and opens the copy', async () => {
    await open(MANAGER);
    expect(words(page.byId('recipe-frozen'))).toContain('مجمّدة');
    expect(words(page.byId('recipe-frozen'))).toContain('أنشئ نسخة جديدة');
    expect(page.byId('recipe')!.querySelector('input, select, textarea')).toBeNull();
    expect(offered()).toEqual(sorted('نسخة جديدة', 'حذف النسخة', 'تعديل البيانات', 'إيقاف الوجبة', 'حذف الوجبة'));

    await page.press('نسخة جديدة');
    const post = t.http.expectOne({ method: 'POST', url: `${ONE}/recipe-versions` });
    expect(post.request.body).toEqual({ nameAr: 'بالبصل المحمّر', mode: 'PerMeal', yieldServings: 1, copyFromVersionId: V2 });
    post.flush({ id: V3 });
    await settle();
    t.http.expectOne(ONE).flush(mealDetail([version(), draft()]));
    t.http.match(`${VERSIONS}/${V2}`).forEach((r) => !r.cancelled && r.flush(recipe()));
    await answer(null, OF_DRAFT());
    expect(url()).toContain(`version=${V3}`);
    expect(versions()).toEqual(['● النسخة 3', 'النسخة 2 (الحالية)']);
    expect(offered()).toContain('حفظ الوصفة');
  });

  it('an answer that comes after another meal was opened changes nothing on it', async () => {
    const OTHER = '0193a000-0000-7000-8000-000000000002';
    const list = async (id: string): Promise<void> => {
      await t.harness.navigateByUrl(`/list?open=${id}`);
      await settle();
      t.http.match((r) => r.method === 'GET' && (r.url === MEALS || r.url === CATEGORIES)).forEach((r) => !r.cancelled && r.flush([]));
      t.http.match(`${MEALS}/${id}`).forEach((r) => !r.cancelled && r.flush(mealDetail([version()], { id })));
      await settle();
      t.http.match(`${VERSIONS}/${V2}`).forEach((r) => !r.cancelled && r.flush(recipe()));
      await settle();
    };
    for (const refused of [true, false]) {
      await go(MANAGER, `/list?open=${MEAL_ID}`);
      await list(MEAL_ID);
      await page.press('نسخة جديدة');
      const late = t.http.expectOne({ method: 'POST', url: `${ONE}/recipe-versions` });
      await list(OTHER);
      await page.press('تعديل البيانات');
      const why = refusal('Meal.Inactive', 'الوجبة موقوفة.');
      if (refused) late.flush(why.body, why.options);
      else late.flush({ id: V3 });
      await settle();
      expect(words(root())).not.toContain('الوجبة موقوفة.');
      expect(url()).toBe(`/list?open=${OTHER}`);
      expect(page.buttons()).toContain('حفظ البيانات');
    }
  });

  it('who may only read is told that it is frozen, and is not sent to make a new version', async () => {
    await open(COOK);
    expect(words(page.byId('recipe-frozen'))).toContain('مجمّدة');
    expect(words(page.byId('recipe-frozen'))).not.toContain('أنشئ');
  });

  // ─── the first recipe ──────────────────────────────────────────────────────────────────────────────────────────────────
  it('a meal without a recipe says so and starts one', async () => {
    await open(MANAGER, mealDetail([]), null);
    expect(words(page.byId('recipe'))).toContain('لا وصفة لهذه الوجبة بعد');
    await page.press('إضافة وصفة');
    const post = t.http.expectOne({ method: 'POST', url: `${ONE}/recipe-versions` });
    expect(post.request.body).toEqual({ nameAr: 'أرز بالدجاج', mode: 'PerMeal', yieldServings: 1, copyFromVersionId: null });
    post.flush({ id: V3 });
    await answer(mealDetail([draft({ version: 1, ingredientCount: 0 })]), recipe(draft({ version: 1 }), []));
    expect(words(page.byId('recipe'))).toContain('أضف الأصناف أولًا');
    expect(page.all<HTMLButtonElement>('button').filter((b) => ['جعلها الحالية', 'تجميد'].includes(words(b))).every((b) => b.disabled)).toBe(true);
  });

  // ─── activate, freeze, delete ──────────────────────────────────────────────────────────────────────────────────────────
  it('«جعلها الحالية» makes the version the current one', async () => {
    await openDraft();
    await page.press('جعلها الحالية');
    t.http.expectOne({ method: 'POST', url: `${VERSIONS}/${V3}/activate` }).flush(null);
    await answer(mealDetail([version({ isCurrent: false }), draft({ isCurrent: true })]), recipe(draft({ isCurrent: true })));
    expect(versions()).toEqual(['● النسخة 3 (الحالية)', 'النسخة 2']);
    expect(offered()).not.toContain('جعلها الحالية');
  });

  it('a refused activation says why beside the button', async () => {
    await openDraft();
    await page.press('جعلها الحالية');
    const why = refusal('Recipe.NoIngredients', 'الوصفة بلا أصناف.');
    t.http.expectOne(`${VERSIONS}/${V3}/activate`).flush(why.body, why.options);
    await answer(THREE(), OF_DRAFT());
    expect(words(root().querySelector('.refusal'))).toBe('الوصفة بلا أصناف.');
  });

  it('freezing says what it does and asks once, inside the window', async () => {
    await openDraft();
    await page.press('تجميد');
    expect(page.all('[role="dialog"]')).toEqual([]);
    expect(words(page.byId('recipe-freeze'))).toContain('لا تتغير بعد التجميد');
    t.http.expectNone((r) => r.url.endsWith('/freeze'));
    await page.press('تأكيد التجميد');
    t.http.expectOne({ method: 'POST', url: `${VERSIONS}/${V3}/freeze` }).flush(null);
    const frozen = draft({ isFrozen: true, frozenAtUtc: '2026-12-25T08:00:00Z' });
    await answer(mealDetail([version(), frozen]), recipe(frozen));
    expect(page.byId('recipe-frozen')).not.toBeNull();
    expect(page.byId('recipe-freeze')).toBeNull();
  });

  it('what is typed is saved first: the version is not activated, frozen or copied without it', async () => {
    await openDraft();
    await page.type(qty(0), '0.1');
    for (const press of ['جعلها الحالية', 'تجميد', 'نسخة جديدة']) {
      await page.press(press);
      expect(words(root())).toContain('احفظ الوصفة أولًا.');
    }
    t.http.expectNone((r) => r.method === 'POST');
    expect(page.byId('recipe-freeze')).toBeNull();
  });

  it('a deleted version gives way to the current one', async () => {
    await openDraft();
    await page.press('حذف النسخة');
    t.http.expectOne((r) => r.url.startsWith(`${VERSIONS}/${V3}/`)).flush({ number: 'RCP_0003', token: 't', rows: [], invDocs: [], servingsRestored: 0, recalculated: [], notes: [], blockers: [] });
    await settle();
    await page.type(page.field('سبب الحذف'), 'تجربة');
    await page.press('حذف');
    t.http.expectOne((r) => r.method !== 'GET' && r.url.startsWith(`${VERSIONS}/${V3}`)).flush({ number: 'RCP_0003' });
    await settle();
    t.http.match(`${VERSIONS}/${V3}`);
    await answer(mealDetail([version()]), recipe());
    expect(versions()).toEqual(['● النسخة 2 (الحالية)']);
    expect(url()).toBe(`/kitchen/masters/meals/${MEAL_ID}`);
  });

  // ─── the meal's data ───────────────────────────────────────────────────────────────────────────────────────────────────
  it('the meal\'s data is edited in its section', async () => {
    await open(MANAGER);
    t.http.expectOne((r) => r.url === CATEGORIES).flush([{ id: 'c1', nameAr: 'وجبات رئيسية', isActive: true }, { id: 'c9', nameAr: 'قديم', isActive: false }]);
    await page.press('تعديل البيانات');
    expect([...page.field('التصنيف').querySelectorAll('option')].map(words)).toEqual(['بلا تصنيف', 'وجبات رئيسية']);
    await page.type(page.field('مدة الصلاحية'), '0');
    await page.press('حفظ البيانات');
    expect(words(page.byId('meal-data'))).toContain('مدة الصلاحية عدد صحيح أكبر من صفر.');
    await page.type(page.field('مدة الصلاحية'), '12');
    await page.press('حفظ البيانات');
    const put = t.http.expectOne({ method: 'PUT', url: ONE });
    expect(put.request.body).toEqual({ nameAr: 'أرز بالدجاج', categoryId: 'c1', unitLabel: 'علبة', shelfLife: 12, shelfLifeUnit: 'Hours', description: null });
    put.flush(null);
    await answer(mealDetail([version()], { shelfLife: 12 }), recipe());
    expect(facts('meal-facts')['تصلح']).toBe('12 ساعة');
  });

  it('a meal is stopped and started again, and a stopped one says what that means', async () => {
    await open(MANAGER);
    await page.press('إيقاف الوجبة');
    const put = t.http.expectOne({ method: 'PUT', url: `${ONE}/active` });
    expect(put.request.body).toEqual({ isActive: false });
    put.flush(null);
    await answer(mealDetail([version()], { isActive: false }), recipe());
    expect(words(root())).toContain('الوجبة الموقوفة لا تُخطط');
    expect(offered()).toContain('تفعيل الوجبة');
  });

  // ─── leaving, the window, the addresses ────────────────────────────────────────────────────────────────────────────────
  it('leaving with something typed asks first: the page, and another version', async () => {
    await openDraft();
    await page.type(qty(0), '0.1');
    expect(TestBed.inject(TypedWork).any()).toBe(true);
    await page.press('النسخة 2 (الحالية)');
    expect(words(page.byId('confirm-window'))).toContain('تغييرات لم تُحفظ');
    await page.press('متابعة التعديل');
    expect(versions()[0]).toBe('● النسخة 3');
    expect(qty(0).value).toBe('0.1');

    const left = TestBed.inject(Router).navigateByUrl('/kitchen/production');
    await settle();
    await page.press('متابعة التعديل');
    expect(await left).toBe(false);

    await page.press('النسخة 2 (الحالية)');
    await page.press('تجاهل التغييرات');
    await answer(null, recipe());
    expect(versions()[1]).toBe('● النسخة 2 (الحالية)');
    expect(page.byId('confirm-window')).toBeNull();
  });

  it('the window has the same content; closing it with something typed asks first', async () => {
    await go(MANAGER, `/list?open=${MEAL_ID}&version=${V3}`);
    t.http.expectOne((r) => r.url === MEALS).flush([meal()]);
    await answer(THREE(), OF_DRAFT());
    expect(words(root().querySelector('[role="dialog"] h2'))).toBe('أرز بالدجاج');
    expect(versions()[0]).toBe('● النسخة 3');
    const close = async (): Promise<void> => {
      page.byId('drawer-close')!.click();
      await settle();
    };
    await page.type(qty(0), '0.1');
    await close();
    await page.press('متابعة التعديل');
    expect(url()).toContain('open=');
    await close();
    await page.press('تجاهل التغييرات');
    expect(url()).toBe('/list');
    expect(page.all('[role="dialog"]')).toEqual([]);
  });

  it('«فتح كصفحة» opens the page at the same version', async () => {
    await go(COOK, `/list?open=${MEAL_ID}&version=${V3}`);
    t.http.expectOne((r) => r.url === MEALS).flush([meal()]);
    await answer(THREE(), recipeWithoutCost(draft()));
    page.byId('drawer-page-link')!.click();
    await settle();
    expect(url()).toBe(`/kitchen/masters/meals/${MEAL_ID}?version=${V3}`);
  });

  it('the page has the way back to the list', async () => {
    await open(COOK);
    expect(page.byId('record-back')!.getAttribute('href')).toBe('/kitchen/production?tab=meals');
    expect(words(root().querySelector('h1'))).toBe('أرز بالدجاج');
    expect(page.all('[role="dialog"]')).toEqual([]);
  });

  it('a meal that is not there says so', async () => {
    await go(COOK, `/kitchen/masters/meals/${MEAL_ID}`);
    t.http.expectOne(ONE).flush({ title: 'Meal.NotFound', status: 404 }, { status: 404, statusText: 'Not Found' });
    await settle();
    expect(words(root())).toContain('هذه الوجبة غير موجودة.');
  });

  it('an old version address opens the meal at that version', async () => {
    await go(COOK, `/kitchen/recipe-versions/${V1}`);
    const old = version({ id: V1, version: 1, isCurrent: false });
    t.http.expectOne(`${VERSIONS}/${V1}`).flush(recipeWithoutCost(old));
    await answer(THREE(), recipeWithoutCost(old));
    expect(url()).toBe(`/kitchen/masters/meals/${MEAL_ID}?version=${V1}`);
    expect(versions()[2]).toBe('● النسخة 1');
  });

  it('an old address of a version that is gone says so, with the way to the meals', async () => {
    await go(COOK, `/kitchen/recipe-versions/${V1}`);
    t.http.expectOne(`${VERSIONS}/${V1}`).flush({ title: 'Recipe.NotFound', status: 404 }, { status: 404, statusText: 'Not Found' });
    await settle();
    expect(words(root())).toContain('هذه النسخة غير موجودة.');
    expect(root().querySelector('a')!.getAttribute('href')).toBe('/kitchen/production?tab=meals');
  });
});
