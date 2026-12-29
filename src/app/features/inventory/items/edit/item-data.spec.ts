import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { itemsWorld, type ItemsWorld, MANAGER, refuse, screen, words } from '../item.fixture';
import { itemsScreen, type ItemsScreen } from './item-edit.fixture';

/** What changes an item from «البيانات», each in a side window of its own; only the wire is faked. */
describe('«البيانات» of an item', () => {
  let world: ItemsWorld;
  let page: ItemsScreen;

  beforeEach(() => {
    screen();
    world = itemsWorld();
    page = itemsScreen(world);
  });
  afterEach(() => {
    screen();
    TestBed.resetTestingModule();
  });

  describe('«تعديل البيانات»', () => {
    const form = (): HTMLElement => page.at('item-edit-dialog')!;
    const edit = async (item: string): Promise<void> => {
      await page.open(MANAGER, `/${item}?section=data`);
      await page.press('تعديل', page.at('item-data')!);
    };

    it('opens with what the item has, and saves what was changed', async () => {
      await edit('rice');
      expect(page.asks(form())).toEqual(['اسم الصنف', 'القسم', 'وحدة المخزون', 'الوصف (اختياري)']);
      expect(['اسم الصنف', 'القسم', 'وحدة المخزون'].map((l) => page.field(l).value)).toEqual(['أرز مصري', 'food', 'bag']);
      await page.fill('اسم الصنف', 'أرز بلدي');
      await page.press('حفظ', form());
      expect(world.sent()).toEqual(['PUT /api/inventory/items/rice {"nameAr":"أرز بلدي","itemGroupId":"food","stockUomId":"bag","description":null}']);
      expect(page.at('item-edit-dialog')).toBeNull();
      expect(world.asked('GET /api/inventory/items/rice')).toHaveLength(2);
    });

    it('the stock unit is settled once stock moved; before that a refusal stands beside it', async () => {
      await edit('rice');
      expect(page.field('وحدة المخزون').disabled).toBe(true);
      TestBed.resetTestingModule();
      world.uomLocked = false;
      await edit('rice');
      await page.fill('وحدة المخزون', 'pc');
      world.answer = (req) => (req.method === 'PUT' ? refuse(409, 'Item.UomOpenWork', 'على هذا الصنف أمر شراء مفتوح.') : null);
      await page.press('حفظ', form());
      expect(page.errorOf('وحدة المخزون')).toBe('على هذا الصنف أمر شراء مفتوح.');
      expect(page.field('وحدة المخزون').value).toBe('pc');
    });

    it('a variant has its own name and description; its group and unit are those of its item', async () => {
      await edit('large');
      expect(page.asks(form())).toEqual(['اسم الصنف', 'الوصف (اختياري)']);
      expect(words(form())).toContain('القسم ووحدة المخزون ومدة الإعارة من الصنف الأصلي');
      await page.fill('اسم الصنف', 'كرسي كبير');
      await page.press('حفظ', form());
      expect(world.sent()).toEqual(['PUT /api/inventory/items/large {"nameAr":"كرسي كبير","itemGroupId":"aids","stockUomId":"pc","description":null}']);
    });

    it('a lending item has its loan days too, sent only when they changed', async () => {
      await edit('chair');
      expect(page.field('مدة الإعارة المعتادة (يوم)').value).toBe('90');
      await page.fill('مدة الإعارة المعتادة (يوم)', '60');
      await page.press('حفظ', form());
      expect(world.sent()).toEqual(['PUT /api/inventory/items/chair/lendable {"isLendable":true,"defaultLoanDays":60}']);
    });

    it('a group and a unit that were stopped stay on the item that has them', async () => {
      Object.assign(world.items[0], { itemGroupId: 'old', stockUomId: 'sack' });
      await edit('rice');
      expect(['القسم', 'وحدة المخزون'].map((l) => page.field(l).value)).toEqual(['old', 'sack']);
      expect([...page.field('القسم').querySelectorAll('option')].map(words)).toEqual(['قسم قديم', 'أجهزة تعويضية', 'مواد غذائية']);
    });
  });

  describe('«سمات الصنف»', () => {
    const form = (): HTMLElement => page.at('item-attributes-dialog')!;
    const edit = async (item: string): Promise<void> => {
      await page.open(MANAGER, `/${item}?section=data`);
      await page.press('تعديل السمات', page.at('item-attributes')!);
    };

    it('are picked together and saved once: what was taken off goes first', async () => {
      world.attributesOf['rice'] = [{ attributeId: 'brand', nameAr: 'الماركة', sortOrder: 1, inUse: false }];
      await edit('rice');
      expect(page.field('الماركة').checked).toBe(true);
      await page.tick('الماركة', form());
      await page.tick('المقاس', form());
      await page.press('حفظ', form());
      expect(world.sent()).toEqual(['DELETE /api/inventory/items/rice/attributes/brand null', 'POST /api/inventory/items/rice/attributes {"attributeId":"size"}']);
      expect(page.at('item-attributes-dialog')).toBeNull();
    });

    it('one that a variant uses is held, and says why', async () => {
      await edit('chair');
      const held = [...form().querySelectorAll('label')].find((l) => words(l).startsWith('المقاس'))!;
      expect(words(held)).toContain('تستخدمها متغيرات');
      expect(held.querySelector('input')!.disabled).toBe(true);
    });

    it('a refusal stands under them, and the next save sends only what is left', async () => {
      await edit('rice');
      await page.tick('المقاس', form());
      await page.tick('الماركة', form());
      world.answer = (req) => (req.method === 'POST' && JSON.stringify(req.body).includes('brand') ? refuse(404, 'ItemAttribute.NotFound', 'السمة غير موجودة أو موقوفة.') : null);
      await page.press('حفظ', form());
      expect(words(form().querySelector('app-item-attribute-picker [role="alert"]'))).toBe('السمة غير موجودة أو موقوفة.');
      world.answer = () => null;
      await page.press('حفظ', form());
      expect(world.sent().map((s) => s.split('attributes ')[1])).toEqual(['{"attributeId":"size"}', '{"attributeId":"brand"}', '{"attributeId":"brand"}']);
    });
  });

  describe('the units', () => {
    const form = (): HTMLElement => page.at('item-unit-dialog')!;
    const units = (): HTMLElement => page.at('item-uoms')!;

    it('a unit of the item is added in its own window, with how many stock units it holds', async () => {
      await page.open(MANAGER, '/rice?section=data');
      await page.press('إضافة وحدة', units());
      expect(page.asks(form())).toEqual(['الوحدة', 'كم شيكارة فيها']);
      await page.press('حفظ', form());
      expect(['الوحدة', 'كم شيكارة فيها'].map((l) => page.errorOf(l, form()))).toEqual(['اختر الوحدة.', 'اكتب عددًا أكبر من صفر.']);
      await page.fill('الوحدة', 'kg', form());
      await page.fill('كم شيكارة فيها', '0.2');
      expect(words(form())).toContain('كل 1 كجم يساوي 0.2 شيكارة');
      await page.press('حفظ', form());
      expect(world.sent()).toEqual(['POST /api/inventory/items/rice/uoms {"uomId":"kg","factor":0.2}']);
      expect(page.at('item-unit-dialog')).toBeNull();
    });

    it('a refused unit says so beside it', async () => {
      await page.open(MANAGER, '/rice?section=data');
      await page.press('إضافة وحدة', units());
      await page.fill('الوحدة', 'kg', form());
      await page.fill('كم شيكارة فيها', '0.2');
      world.answer = (req) => (req.method === 'POST' ? refuse(409, 'ItemUom.Duplicate', 'للصنف تحويل لهذه الوحدة بالفعل.') : null);
      await page.press('حفظ', form());
      expect(page.errorOf('الوحدة', form())).toBe('للصنف تحويل لهذه الوحدة بالفعل.');
    });

    it('a unit of the item goes only after a question; the stock unit has no such button', async () => {
      world.unitsOf['rice'] = [{ uomId: 'kg', nameAr: 'كجم', factor: 0.2, source: 'Item' }];
      await page.open(MANAGER, '/rice?section=data');
      expect(page.buttons(units())).toEqual(['إضافة وحدة', 'إزالة']);
      await page.press('إزالة', units());
      expect(world.sent()).toEqual([]);
      expect(words(page.at('confirm-window'))).toContain('المستندات السابقة لا تتغير.');
      await page.press('إزالة', page.at('confirm-window')!);
      expect(world.sent()).toEqual(['DELETE /api/inventory/items/rice/uoms/kg null']);
      expect(page.at('confirm-window')).toBeNull();
    });
  });

  describe('«حد الطلب» of every warehouse', () => {
    const form = (): HTMLElement => page.at('item-levels-dialog')!;
    const [MAIN, BRANCH] = ['المخزن الرئيسي', 'مخزن الفرع'];
    const PUT = 'PUT /api/inventory/items/rice/reorder-levels';

    it('is written in one window and saved once: only what changed is sent, and an empty one is no level', async () => {
      await page.open(MANAGER, '/rice?section=data');
      await page.press('تحديد حد الطلب', page.at('item-reorder')!);
      expect(page.asks(form())).toEqual([MAIN, BRANCH]);
      expect([MAIN, BRANCH].map((l) => page.field(l, form()).value)).toEqual(['12', '']);
      expect(words(form())).toContain('الرصيد الآن 5 شيكارة');
      await page.fill(BRANCH, '8', form());
      await page.press('حفظ', form());
      expect(world.sent()).toEqual([`${PUT} {"warehouseId":"w2","minQty":8}`]);
      expect(page.at('item-levels-dialog')).toBeNull();
      await page.press('تحديد حد الطلب', page.at('item-reorder')!);
      await page.fill(MAIN, '', form());
      await page.press('حفظ', form());
      expect(world.sent()[1]).toBe(`${PUT} {"warehouseId":"w1","minQty":0}`);
    });

    it('a wrong number is said beside its warehouse before anything is sent', async () => {
      await page.open(MANAGER, '/rice?section=data');
      await page.press('تحديد حد الطلب', page.at('item-reorder')!);
      await page.fill(MAIN, '20', form());
      await page.fill(BRANCH, '-1', form());
      await page.press('حفظ', form());
      expect(page.errorOf(BRANCH, form())).toBe('اكتب رقمًا من صفر فأكثر، بثلاث خانات عشرية على الأكثر.');
      expect(page.errorOf(MAIN, form())).toBe('');
      expect(world.sent()).toEqual([]);
    });

    it('a refused warehouse says so beside its field, the others are saved, and the next save sends only it', async () => {
      await page.open(MANAGER, '/rice?section=data');
      await page.press('تحديد حد الطلب', page.at('item-reorder')!);
      await page.fill(MAIN, '20', form());
      await page.fill(BRANCH, '8', form());
      world.answer = (req) => (req.method === 'PUT' && JSON.stringify(req.body).includes('w1') ? refuse(404, 'Warehouse.NotFound', 'المخزن غير موجود.') : null);
      await page.press('حفظ', form());
      expect(page.errorOf(MAIN, form())).toBe('المخزن غير موجود.');
      expect(page.field(MAIN, form()).value).toBe('20');
      world.answer = () => null;
      await page.press('حفظ', form());
      expect(world.sent()).toEqual([`${PUT} {"warehouseId":"w1","minQty":20}`, `${PUT} {"warehouseId":"w2","minQty":8}`, `${PUT} {"warehouseId":"w1","minQty":20}`]);
    });

    it('a level of 0 reads as none on «الآن», which then offers to set one', async () => {
      world.levels['oil'] = world.levels['oil'].map((l) => ({ ...l, minimum: 0 }));
      await page.open(MANAGER, '/oil');
      expect(words(page.at('item-need'))).toContain('لا حد طلب لهذا الصنف');
      expect([...page.at('item-balances')!.querySelectorAll('tbody td, tbody th')].map(words)).toContain('—');
      await page.press('تحديد حد الطلب', page.at('item-need')!);
      expect(form()).not.toBeNull();
    });
  });
});
