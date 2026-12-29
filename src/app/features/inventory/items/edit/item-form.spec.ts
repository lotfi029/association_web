import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import { itemsWorld, type ItemsWorld, MANAGER, refuse, screen, words } from '../item.fixture';
import { itemsScreen, type ItemsScreen } from './item-edit.fixture';

/** «صنف جديد», through the real page, router, stores and HTTP client; only the wire is faked. */
describe('«صنف جديد»', () => {
  let world: ItemsWorld;
  let page: ItemsScreen;
  const form = (): HTMLElement => page.at('item-create-dialog')!;

  beforeEach(() => {
    screen();
    world = itemsWorld();
    page = itemsScreen(world);
  });
  afterEach(() => {
    screen();
    TestBed.resetTestingModule();
  });

  it('asks which of the three kinds it is, and then only what that kind needs', async () => {
    await page.open(MANAGER, '?new=1');
    expect(page.asks(form())).toEqual(['نوع الصنف', 'اسم الصنف', 'القسم', 'وحدة المخزون']);
    await page.tick('صنف عهدة', form());
    expect(page.asks(form())).toEqual(['نوع الصنف', 'اسم الصنف', 'القسم', 'وحدة المخزون', 'مدة الإعارة المعتادة (يوم)']);
    await page.tick('صنف له متغيرات', form());
    expect(page.asks(form())).toEqual(['نوع الصنف', 'اسم الصنف', 'القسم', 'وحدة المخزون', 'السمات']);
  });

  const start = async (): Promise<void> => {
    await page.open(MANAGER, '?new=1');
    world.items.push({ ...world.items[1], id: 'made', nameAr: 'كرسي حمام' });
    await page.fill('اسم الصنف', 'كرسي حمام');
    await page.fill('القسم', 'aids');
    await page.fill('وحدة المخزون', 'pc');
  };
  const made = (over: object): string =>
    `POST /api/inventory/items ${JSON.stringify({ code: null, nameAr: 'كرسي حمام', itemGroupId: 'aids', stockUomId: 'pc', description: null, attributeIds: null, isLendable: false, defaultLoanDays: null, ...over })}`;

  it('a «صنف» is made with its name, group and unit, and opens in its window', async () => {
    await start();
    await page.press('حفظ', form());
    expect(world.sent()).toEqual([made({})]);
    expect(page.at('item-create-dialog')).toBeNull();
    expect(page.url()).toBe('/inventory/items?open=made');
  });

  it('a «صنف عهدة» is made with its loan days', async () => {
    await start();
    await page.tick('صنف عهدة', form());
    await page.fill('مدة الإعارة المعتادة (يوم)', '90');
    await page.press('حفظ', form());
    expect(world.sent()).toEqual([made({ isLendable: true, defaultLoanDays: 90 })]);
  });

  it('a «صنف له متغيرات» is made with its attributes, and opens where its variants are made', async () => {
    await start();
    Object.assign(world.items.at(-1)!, { kind: 'Template' });
    await page.tick('صنف له متغيرات', form());
    await page.tick('المقاس', form());
    await page.press('حفظ', form());
    expect(world.sent()).toEqual([made({ attributeIds: ['size'] })]);
    expect(page.url()).toBe('/inventory/items?open=made&section=variants');
    expect(page.buttons()).toContain('متغيرات جديدة');
  });

  it('what is missing is said beside its own field, and nothing is sent', async () => {
    await page.open(MANAGER, '?new=1');
    await page.tick('صنف له متغيرات', form());
    await page.press('حفظ', form());
    expect(['اسم الصنف', 'القسم', 'وحدة المخزون'].map((l) => page.errorOf(l))).toEqual(['اكتب اسم الصنف.', 'اختر القسم.', 'اختر وحدة المخزون.']);
    expect(words(form().querySelector('app-item-attribute-picker'))).toContain('اختر سمة واحدة على الأقل.');
    await page.tick('صنف عهدة', form());
    await page.fill('مدة الإعارة المعتادة (يوم)', '0');
    await page.press('حفظ', form());
    expect(page.errorOf('مدة الإعارة المعتادة (يوم)')).toBe('مدة الإعارة من 1 إلى 3650 يومًا.');
    expect(world.sent()).toEqual([]);
  });

  it('goes to the first field that is wrong, wherever it is in the form', async () => {
    await start();
    const shown = page.root();
    document.body.append(shown); // only what is in the document takes the focus
    onTestFinished(() => shown.remove()); // the spec files of one worker share the document
    await page.tick('صنف له متغيرات', form());
    await page.press('حفظ', form());
    expect(words(document.activeElement!.closest('label'))).toBe('المقاس');
    world.answer = (req) => (req.method === 'POST' ? refuse(400, 'Item.UomNotFound', 'الوحدة غير موجودة أو موقوفة.') : null);
    await page.tick('المقاس', form());
    await page.press('حفظ', form());
    expect(document.activeElement).toBe(page.field('وحدة المخزون'));
  });

  it("a refusal shows the server's sentence beside the field it is about, and nothing typed is lost", async () => {
    await start();
    world.answer = (req) => (req.method === 'POST' ? refuse(400, 'Item.GroupNotFound', 'القسم غير موجود أو موقوف.') : null);
    await page.press('حفظ', form());
    expect(page.errorOf('القسم')).toBe('القسم غير موجود أو موقوف.');
    // A check of the server's own names the field itself.
    world.answer = (req) => (req.method === 'POST' ? refuse(400, 'Validation.Failed', 'x', { NameAr: ['الاسم أطول من 200 حرف.'] }) : null);
    await page.press('حفظ', form());
    expect(page.errorOf('اسم الصنف')).toBe('الاسم أطول من 200 حرف.');
    expect(page.errorOf('القسم')).toBe('');
    expect(page.field('اسم الصنف').value).toBe('كرسي حمام');
  });

  it('a refusal of the code opens the details, where the code is; one about no field stands under the form', async () => {
    await start();
    world.answer = (req) => (req.method === 'POST' ? refuse(409, 'Product.SkuTaken', 'رمز الصنف مستخدم بالفعل.') : null);
    await page.press('حفظ', form());
    expect(page.errorOf('الكود (اختياري)')).toBe('رمز الصنف مستخدم بالفعل.');
    world.answer = (req) => (req.method === 'POST' ? refuse(409, 'Other.Thing', 'سبب آخر.') : null);
    await page.press('حفظ', form());
    expect(words(form().querySelector('.refusal'))).toBe('سبب آخر.');
  });

  it('one attribute at most names the unit: the others wait, and the stock unit is then only the usual one', async () => {
    await start();
    await page.tick('صنف له متغيرات', form());
    await page.tick('العبوة', form());
    const boxes = [...form().querySelectorAll<HTMLInputElement>('app-item-attribute-picker input[type="checkbox"]')];
    expect(boxes.map((b) => `${words(b.closest('label'))} ${b.disabled}`)).toEqual(['المقاس false', 'الماركة false', 'العبوة (وحدة قياس) false', 'الوزن (وحدة قياس) true']);
    expect(words(form())).toContain('كل متغير يأخذ وحدته من سمة الوحدة');
  });

  it('a «صنف عهدة» is counted in whole units: a unit that takes fractions is not offered', async () => {
    await page.open(MANAGER, '?new=1');
    const units = (): string[] => [...page.field('وحدة المخزون').querySelectorAll('option:not([value=""])')].map(words);
    expect(units()).toEqual(['شيكارة', 'قطعة', 'كجم']);
    await page.fill('وحدة المخزون', 'kg');
    await page.tick('صنف عهدة', form());
    expect(units()).toEqual(['شيكارة', 'قطعة']);
    expect(page.field('وحدة المخزون').value).toBe('');
  });
});
