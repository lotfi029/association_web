import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { refusal, screen, words } from '../meals-out/hand-out.fixture';
import { chicken, draft, ingredient, MANAGER, mealDetail, MEAL_ID, recipe, V1, V3, version, VERSIONS } from './meal.fixture';
import { mealScreens, OF_DRAFT, THREE } from './meal-screens.fixture';

describe('a recipe version edited in its rows', () => {
  const t = mealScreens();
  const { root, answer, openDraft, page, settle } = t;

  beforeEach(() => {
    localStorage.clear();
    screen();
  });
  afterEach(() => TestBed.resetTestingModule());

  const qty = (nth: number): HTMLInputElement => page.field('الكمية للحصة (كجم)', nth);
  const saveButton = (): HTMLButtonElement => page.byId('kversion-save')!.querySelector('button') ?? (page.byId('kversion-save') as HTMLButtonElement);

  it('quantities are typed in the rows, and only what changed is sent', async () => {
    await openDraft();
    expect([qty(0).value, qty(1).value]).toEqual(['0.12', '0.15']);
    expect(saveButton().disabled).toBe(true);
    await page.type(qty(1), '0.2');
    await page.press('حفظ الوصفة');
    const put = t.http.expectOne({ method: 'PUT', url: `${VERSIONS}/${V3}/ingredients/i-chicken` });
    expect(put.request.body).toEqual({ uomId: 'kg', qty: 0.2, notes: null });
    put.flush(null);
    t.http.expectNone((r) => r.method !== 'GET');
    await answer(THREE(), recipe(draft(), [ingredient(), chicken({ qty: 0.2 })]));
    expect(saveButton().disabled).toBe(true);
    expect(qty(1).value).toBe('0.2');
  });

  it('a save that is still running when another version is opened goes on with its own, and says nothing on the other', async () => {
    const OTHER = draft({ id: V1, code: 'RCP_0004', version: 4 });
    const meal = mealDetail([version(), draft(), OTHER]);
    await t.open(MANAGER, meal, OF_DRAFT(), `?version=${V3}`);
    await page.type(qty(0), '0.3');
    await page.type(qty(1), '0.2');
    await page.press('حفظ الوصفة');
    const first = t.http.expectOne({ method: 'PUT', url: `${VERSIONS}/${V3}/ingredients/i-rice` });

    await t.harness.navigateByUrl(`/kitchen/masters/meals/${MEAL_ID}?version=${V1}`);
    await answer(null, recipe(OTHER));
    await page.type(qty(1), '0.9');
    const why = refusal('RecipeVersion.Frozen', 'النسخة مجمّدة.');
    first.flush(why.body, why.options);
    await settle();
    const second = t.http.expectOne((r) => r.method === 'PUT');
    expect([second.request.url, second.request.body]).toEqual([`${VERSIONS}/${V3}/ingredients/i-chicken`, { uomId: 'kg', qty: 0.2, notes: null }]);
    second.flush(null);
    await settle();
    t.http.match(`${VERSIONS}/${V1}`).forEach((r) => !r.cancelled && r.flush(recipe(OTHER)));
    await settle();
    expect(words(page.byId('recipe'))).not.toContain('النسخة مجمّدة.');
    expect(words(root())).not.toContain('لم يُحفظ كل شيء');
    expect(qty(1).value).toBe('0.9');
  });

  it('the version\'s name and kind are part of the recipe', async () => {
    await openDraft();
    await page.type(page.field('اسم النسخة'), 'للمناسبات');
    await page.type(page.field('الكميات'), 'PerBatch');
    await page.press('حفظ الوصفة');
    expect(words(page.byId('recipe'))).toContain('حجم الدفعة عدد صحيح أكبر من صفر.');
    t.http.expectNone({ method: 'PUT', url: `${VERSIONS}/${V3}` });
    await page.type(page.field('حجم الدفعة (حصص)'), '50');
    await page.press('حفظ الوصفة');
    expect(t.http.expectOne({ method: 'PUT', url: `${VERSIONS}/${V3}` }).request.body).toEqual({ nameAr: 'للمناسبات', mode: 'PerBatch', yieldServings: 50 });
  });

  it('nothing typed, or zero, is refused beside its row, and nothing is sent', async () => {
    await openDraft();
    for (const [typed, said] of [['', 'الكمية مطلوبة.'], ['0', 'الكمية يجب أن تكون أكبر من صفر.']]) {
      await page.type(qty(0), typed);
      await page.press('حفظ الوصفة');
      expect(words(page.byId('recipe-row-i-rice'))).toContain(said);
    }
    t.http.expectNone((r) => r.method === 'PUT');
  });

  it('an item\'s unit and note are under «الوحدة والملاحظة»', async () => {
    await openDraft();
    await page.press('الوحدة والملاحظة');
    t.http.expectOne('/api/inventory/items/rice/uoms').flush([
      { uomId: 'kg', nameAr: 'كجم', factor: 1, source: 'Stock' },
      { uomId: 'g', nameAr: 'جرام', factor: 0.001, source: 'Global' },
    ]);
    await settle();
    await page.type(page.field('الوحدة'), 'g');
    await page.type(page.field('الكمية للحصة (جرام)'), '120');
    await page.type(page.field('ملاحظة'), 'حبة طويلة');
    await page.press('حفظ الوصفة');
    expect(t.http.expectOne(`${VERSIONS}/${V3}/ingredients/i-rice`).request.body).toEqual({ uomId: 'g', qty: 120, notes: 'حبة طويلة' });
  });

  it('a removed item can be brought back until the recipe is saved', async () => {
    await openDraft();
    await page.press('إزالة');
    await page.press('تراجع');
    expect(saveButton().disabled).toBe(true);
    await page.press('إزالة');
    await page.press('حفظ الوصفة');
    t.http.expectOne({ method: 'DELETE', url: `${VERSIONS}/${V3}/ingredients/i-rice` }).flush(null);
    await answer(THREE(), recipe(draft(), [chicken()]));
    expect(page.byId('recipe-row-i-rice')).toBeNull();
  });

  it('an item template is marked, in a version that can be edited and in a frozen one', async () => {
    const rows = [ingredient({ isTemplate: true }), chicken()];
    await t.open(MANAGER, THREE(), recipe(draft(), rows), `?version=${V3}`);
    expect(words(page.byId('recipe-row-i-rice'))).toContain('قالب');
    expect(words(page.byId('recipe-row-i-chicken'))).not.toContain('قالب');
    await t.open(MANAGER, THREE(), recipe(version(), rows));
    const said = [...page.byId('recipe-rows')!.querySelectorAll('tbody th')].map((cell) => words(cell).includes('قالب'));
    expect(said).toEqual([true, false]);
  });

  const products = [
    { id: 'onion', sku: 'ITM_3', nameAr: 'بصل', unitNameAr: 'كجم', allowsFractions: true, isActive: true, stockUomId: 'kg', isTemplate: false },
    { id: 'any-rice', sku: 'ITM_4', nameAr: 'أرز (قالب)', unitNameAr: 'كجم', allowsFractions: true, isActive: true, stockUomId: 'kg', isTemplate: true },
  ];
  async function pickOnion(): Promise<void> {
    await page.choose('صنف آخر', 0, () => t.http.expectOne((r) => r.url === '/api/kitchen/lookups/products').flush(products));
    t.http.expectOne('/api/inventory/items/onion/uoms').flush([{ uomId: 'kg', nameAr: 'كجم', factor: 1, source: 'Stock' }]);
    await settle();
  }
  const addQty = (): HTMLInputElement => page.byId('recipe-add')!.querySelector('input[type="number"]')!;

  it('an item is added in a row, and what was typed in the others stays', async () => {
    await openDraft();
    await page.type(qty(1), '0.2');
    await pickOnion();
    await page.press('إضافة');
    expect(words(page.byId('recipe-add'))).toContain('الكمية مطلوبة.');
    await page.type(addQty(), '0.03');
    await page.press('إضافة');
    const post = t.http.expectOne({ method: 'POST', url: `${VERSIONS}/${V3}/ingredients` });
    expect(post.request.body).toEqual({ itemId: 'onion', uomId: 'kg', qty: 0.03, notes: null });
    post.flush({ id: 'i-onion' });
    await answer(THREE(), recipe(draft(), [ingredient(), chicken(), ingredient({ id: 'i-onion', itemId: 'onion', itemNameAr: 'بصل', qty: 0.03 })]));
    expect(words(page.byId('recipe-row-i-onion'))).toContain('بصل');
    expect(qty(1).value).toBe('0.2');
    expect(addQty().value).toBe('');
  });

  it('a refused item says why in the server\'s words, and «حفظ الوصفة» adds one that was left typed', async () => {
    await openDraft();
    await pickOnion();
    await page.type(addQty(), '0.03');
    await page.press('حفظ الوصفة');
    const why = refusal('Recipe.DuplicateIngredient', 'الصنف موجود في هذه النسخة.');
    t.http.expectOne({ method: 'POST', url: `${VERSIONS}/${V3}/ingredients` }).flush(why.body, why.options);
    await answer(THREE(), OF_DRAFT());
    expect(words(page.byId('recipe-add'))).toContain('الصنف موجود في هذه النسخة.');
    expect(addQty().value).toBe('0.03');
  });

  it('one refused row keeps what was typed and says why beside it; the other is saved', async () => {
    await openDraft();
    await page.type(qty(0), '0.1');
    await page.type(qty(1), '0.2');
    await page.press('حفظ الوصفة');
    const why = refusal('Recipe.QuantityRequired', 'كمية غير مقبولة.');
    t.http.expectOne(`${VERSIONS}/${V3}/ingredients/i-rice`).flush(why.body, why.options);
    await settle();
    t.http.expectOne(`${VERSIONS}/${V3}/ingredients/i-chicken`).flush(null);
    await answer(THREE(), recipe(draft(), [ingredient(), chicken({ qty: 0.2 })]));
    expect(words(page.byId('recipe-row-i-rice'))).toContain('كمية غير مقبولة.');
    expect(words(root())).toContain('لم يُحفظ كل شيء');
    expect([qty(0).value, qty(1).value]).toEqual(['0.1', '0.2']);
    expect(saveButton().disabled).toBe(false);
  });

  it('frozen by a line meanwhile: the refusal is shown and the version turns read only', async () => {
    await openDraft();
    await page.type(qty(0), '0.1');
    await page.press('حفظ الوصفة');
    const why = refusal('Recipe.Frozen', 'هذه النسخة مستخدمة في الإنتاج ومجمّدة.');
    t.http.expectOne(`${VERSIONS}/${V3}/ingredients/i-rice`).flush(why.body, why.options);
    const frozen = draft({ isFrozen: true, frozenAtUtc: '2026-12-25T08:00:00Z' });
    await answer(mealDetail([version(), frozen]), recipe(frozen));
    expect(words(root())).toContain('هذه النسخة مستخدمة في الإنتاج ومجمّدة.');
    expect(page.byId('recipe-frozen')).not.toBeNull();
    expect(page.byId('recipe')!.querySelector('input')).toBeNull();
  });
});
