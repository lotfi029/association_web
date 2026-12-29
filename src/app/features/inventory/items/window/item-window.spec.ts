import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { itemsWorld, type ItemsWorld, MANAGER, ok, refuse, screen, STOREKEEPER, words } from '../item.fixture';
import { ItemPage } from '../page/item-page';

@Component({ template: '' })
class Elsewhere {}

/** An item on its own page, through the real router, stores and HTTP client; its window shows the same content. */
describe('an item in one window and page', () => {
  let world: ItemsWorld;
  let harness: RouterTestingHarness;
  const root = (): HTMLElement => harness.routeNativeElement!;
  const all = (selector: string): HTMLElement[] => [...root().querySelectorAll<HTMLElement>(selector)];
  const at = (id: string): HTMLElement | null => root().querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const url = (): string => decodeURIComponent(TestBed.inject(Router).url);

  beforeEach(() => {
    screen();
    world = itemsWorld();
  });
  afterEach(() => {
    screen();
    TestBed.resetTestingModule();
  });

  const settle = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    harness.detectChanges();
  };
  async function open(held: readonly string[], id = 'rice', query = ''): Promise<void> {
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'inventory/items/:id', component: ItemPage }, { path: '**', component: Elsewhere }]), ...world.providers(held)],
    });
    harness = await RouterTestingHarness.create(`/inventory/items/${id}${query}`);
    await settle();
  }
  const press = async (text: string, within: ParentNode = root()): Promise<void> => {
    const seen = [...within.querySelectorAll<HTMLElement>('button, a')];
    const button = seen.find((b) => words(b) === text);
    if (!button) throw new Error(`no button «${text}» in ${seen.map(words).join(' | ')}`);
    button.click();
    await settle();
  };
  const tabs = (): string[] => all('[role="tab"]').map(words);
  const openTab = (): string => words(root().querySelector('[role="tab"][aria-selected="true"]'));
  const rows = (id: string): string[][] => [...(at(id)?.querySelectorAll('tbody tr') ?? [])].map((r) => [...r.querySelectorAll('td, th')].map(words));

  it('opens on «الآن»; «العهدة» is there for a lending item and «المتغيرات» for one that has them', async () => {
    await open(MANAGER);
    expect(tabs()).toEqual(['الآن', 'الحركات', 'البيانات', 'الموردون']);
    expect(openTab()).toBe('الآن');
    TestBed.resetTestingModule();
    await open(MANAGER, 'chair');
    expect(tabs()).toEqual(['الآن', 'الحركات', 'البيانات', 'الموردون', 'العهدة', 'المتغيرات']);
  });

  it('«الآن» says what the item needs, and each warehouse its balance beside «حد الطلب»', async () => {
    await open(MANAGER);
    expect(words(at('item-need'))).toContain('الرصيد تحت حد الطلب في المخزن الرئيسي ومخزن الفرع.');
    expect(rows('item-balances')).toEqual([
      ['المخزن الرئيسيمطلوب شراء 3', '5 شيكارة', '12', '50.00 ج.م.متوسط 10.00 ج.م.', 'شراء'],
      ['مخزن الفرع', '0 شيكارة', '4', '—', 'شراء'],
    ]);
    expect(words(at('item-total'))).toBe('كل المخازن: 5 شيكارة القيمة: 50.00 ج.م.');
  });

  it('an item with variants names the variants that run low, each opening its own window', async () => {
    await open(MANAGER, 'chair');
    expect(words(at('item-need'))).toBe('رصيد بعض المتغيرات تحت حد الطلب.');
    expect(rows('item-variant-shortages')).toEqual([['كرسي متحرك كبير', 'المخزن الرئيسي', '1 من 3', 'شراء']]);
    await press('كرسي متحرك كبير');
    expect(url()).toBe('/inventory/items/large');
    expect(words(at('item-need'))).toContain('الرصيد تحت حد الطلب في المخزن الرئيسي.');
  });

  it('never says the balance is enough when it could not be checked', async () => {
    world.answer = (req) => (req.url.endsWith('/reports/low-stock') ? refuse(500, 'x', 'x') : null);
    await open(MANAGER);
    // The balances themselves say it for an item with no variants.
    expect(words(at('item-need'))).toBe('الرصيد تحت حد الطلب في المخزن الرئيسي ومخزن الفرع.');
    TestBed.resetTestingModule();
    await open(MANAGER, 'chair');
    expect(words(at('item-need'))).toBe('تعذّر التحقق من حد الطلب للمتغيرات.');
  });

  it('says when nothing is needed, when it is stopped, and when no level was ever set, with the way to set one', async () => {
    await open(MANAGER, 'oil');
    expect(words(at('item-need'))).toBe('الرصيد كافٍ: لا مخزن تحت حد الطلب.');
    await press('إيقاف');
    expect(words(at('item-need'))).toContain('هذا الصنف موقوف');
    expect(all('button').map(words)).toContain('إعادة التشغيل');
    TestBed.resetTestingModule();
    world.levels['oil'] = world.levels['oil'].map((l) => ({ ...l, minimum: null }));
    world.items.find((i) => i.id === 'oil')!.isActive = true;
    await open(MANAGER, 'oil');
    await press('تحديد حد الطلب');
    expect(url()).toBe('/inventory/items/oil');
    expect(at('item-levels-dialog')).not.toBeNull();
  });

  it('stopping that is refused leaves the item as it was, with the reason beside the button', async () => {
    await open(MANAGER, 'chair');
    world.answer = (req) => (req.method === 'PUT' ? refuse(409, 'Item.TemplateHasActiveVariants', 'أوقف متغيرات الصنف أولًا.') : null);
    await press('إيقاف');
    expect(words(at('item-refusal'))).toBe('أوقف متغيرات الصنف أولًا.');
    expect(all('button').map(words)).toContain('إيقاف');
  });

  it('«شراء» beside a warehouse opens the order there, with the item\'s other shortages behind it', async () => {
    await open(MANAGER);
    await press('شراء', at('item-balances')!.querySelectorAll('tbody tr')[1]);
    expect(world.bought).toEqual([{ rows: ['أرز مصري · w1', 'أرز مصري · w2'], at: 'w2' }]);
  });

  it('«شراء» is only for a warehouse whose orders the person may write', async () => {
    world.warehouses = world.warehouses.map((w) => ({ ...w, canOperate: w.id === 'w2' }));
    world.answer = (req) => (req.url === '/api/inventory/warehouses/mine' ? ok({ hasAll: true, canOperateAll: false, warehouses: world.warehouses }) : null);
    await open(STOREKEEPER);
    expect(rows('item-balances').map((r) => [r[0], r.at(-1)])).toEqual([['المخزن الرئيسيمطلوب شراء 3', ''], ['مخزن الفرع', 'شراء']]);
    await press('شراء', at('item-buy')!);
    expect(world.bought).toEqual([{ rows: ['أرز مصري · w2'] }]);
    TestBed.resetTestingModule();
    world.warehouses = world.warehouses.map((w) => ({ ...w, canOperate: false }));
    await open(STOREKEEPER);
    expect(all('button').map(words)).not.toContain('شراء');
  });

  it('a value the reader is not sent is not on the screen, neither as 0 nor as a column', async () => {
    world.balances['warehouse'] = world.balances['warehouse'].map((b) => ({ ...b, value: null, rate: null }));
    world.answer = (req) =>
      req.url.endsWith('/reports/stock-balance') ? ok({ asOf: '2026-12-29', groupBy: 'warehouse', totalValue: null, totalCount: 1, rows: world.balances['warehouse'] }) : null;
    await open(STOREKEEPER);
    expect(rows('item-balances')[0]).toEqual(['المخزن الرئيسيمطلوب شراء 3', '5 شيكارة', '12', 'شراء']);
    expect(words(at('item-total'))).toBe('كل المخازن: 5 شيكارة');
  });

  it('the old sections of the page still open what they held', async () => {
    for (const [old, tab] of [['balance', 'الآن'], ['links', 'الحركات'], ['uoms', 'البيانات'], ['reorder', 'البيانات'], ['data', 'البيانات'], ['lending', 'العهدة']]) {
      await open(MANAGER, 'chair', `?section=${old}`);
      expect([old, openTab()]).toEqual([old, tab]);
      TestBed.resetTestingModule();
    }
  });

  it('a person sees only the tabs their permissions read, and no call is refused', async () => {
    await open(['Inventory.Products.View']);
    expect(tabs()).toEqual([]); // one part: no tabs to choose from
    expect(at('item-data')).not.toBeNull();
    expect(world.calls.filter((c) => /reports|stock-levels|supplier-products|lending/.test(c.url))).toEqual([]);
  });

  it('an item that is not there says so', async () => {
    await open(MANAGER, 'gone');
    expect(words(at('item-missing'))).toBe('الصنف غير موجود أو خارج صلاحياتك.');
  });

  const typed = async (label: string, value: string, within: ParentNode = root()): Promise<void> => {
    const l = [...within.querySelectorAll('label')].find((x) => words(x) === label);
    if (!l) throw new Error(`no field «${label}» in ${[...within.querySelectorAll('label')].map(words).join(' | ')}`);
    const field = root().querySelector<HTMLInputElement>(`[id="${l.htmlFor}"]`)!;
    field.value = value;
    field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'input'));
    await settle();
  };
  const links = (id: string): string[] => [...(at(id)?.querySelectorAll('a') ?? [])].map((a) => `${words(a)} → ${a.getAttribute('href')}`);

  describe('«الحركات»', () => {
    it('explains the balance: the newest movement first, each with the balance after it and its document', async () => {
      await open(MANAGER);
      await press('الحركات');
      expect(url()).toBe('/inventory/items/rice?section=moves');
      const [ledger] = world.asked('GET /api/inventory/reports/stock-ledger');
      expect([ledger.params.get('itemId'), ledger.params.get('sort')]).toEqual(['rice', '-date']);
      expect(rows('item-moves')).toEqual([
        ['صرفSI-2026-0009', '20/12/2026', 'المخزن الرئيسي', '-7', '5'],
        ['رصيد أول المدةOB-2026-0001', '01/12/2026', 'المخزن الرئيسي', '+12', '12'],
      ]);
      expect(links('item-moves')).toEqual(['SI-2026-0009 → /inventory/documents/doc2', 'OB-2026-0001 → /inventory/documents/doc1']);
    });

    it('the counts are links that open each list filtered to the item, only those the person may open', async () => {
      await open(MANAGER, 'rice', '?section=moves');
      expect(links('item-counts')).toEqual([
        'رصيد أول المدة 1 → /inventory/documents?tab=ob&itemId=rice',
        'صرف 4 → /inventory/documents?tab=si&itemId=rice',
        'تسوية 2 → /inventory/documents?tab=sa&itemId=rice',
        'أوامر الشراء 3 → /inventory/purchase-orders?tab=purchase-orders&itemId=rice',
        'الأجهزة 5 → /inventory/lending?tab=units&productId=rice',
      ]);
      TestBed.resetTestingModule();
      await open(STOREKEEPER, 'rice', '?section=moves');
      expect(links('item-counts').map((l) => l.split(' → ')[0])).toEqual(['صرف 4', 'أوامر الشراء 3', 'الأجهزة 5']);
      expect(links('item-moves')).toEqual(['SI-2026-0009 → /inventory/documents/doc2']);
    });

    it('an item with variants shows their movements too, each with its variant', async () => {
      await open(MANAGER, 'chair', '?section=moves');
      const [ledger] = world.asked('GET /api/inventory/reports/stock-ledger');
      expect([ledger.params.get('templateId'), ledger.params.get('itemId')]).toEqual(['chair', null]);
      expect(rows('item-moves')[0]).toContain('أرز مصري');
    });
  });

  describe('«الموردون»', () => {
    it('lists who supplies it, the preferred one first, and only reads for a person who may not change them', async () => {
      await open(STOREKEEPER);
      await press('الموردون');
      expect(rows('item-suppliers')).toEqual([
        ['مؤسسة الأمل', '—', 'المفضّل'],
        ['شركة النورR-1', '12.50 ج.م.', ''],
      ]);
      expect(all('button').map(words)).not.toContain('ربط مورد');
    });

    it('sets the preferred supplier in one press', async () => {
      await open(MANAGER, 'rice', '?section=suppliers');
      await press('جعله المفضّل');
      expect(world.sent()).toEqual(['PUT /api/supplier-products/l1/preferred {}']);
      expect(world.asked('GET /api/supplier-products/by-product/rice')).toHaveLength(2);
    });

    it('links a supplier in a window of its own; one already linked cannot be picked again', async () => {
      await open(MANAGER, 'rice', '?section=suppliers');
      await press('ربط مورد');
      const input = root().querySelector<HTMLInputElement>('[data-testid="item-supplier-link"] .ams-entity-picker__input')!;
      input.dispatchEvent(new Event('focus'));
      input.value = 'ا';
      input.dispatchEvent(new Event('input'));
      await settle();
      const options = all('[role="option"]');
      expect(options.map((o) => `${words(o)} ${o.getAttribute('aria-disabled') === 'true'}`)).toEqual(['التوحيد للتجارة false', 'شركة النور — مرتبط بالفعل true', 'مؤسسة الأمل — مرتبط بالفعل true']);
      options[0].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      await settle();
      await press('ربط');
      expect(world.sent()).toEqual(['POST /api/supplier-products {"supplierId":"s3","productId":"rice","supplierSku":null,"lastKnownUnitValue":null,"notes":null}']);
    });

    it('unlinks after a confirmation, and a refusal shows the server\'s sentence', async () => {
      await open(MANAGER, 'rice', '?section=suppliers');
      world.answer = (req) => (req.method === 'DELETE' ? refuse(409, 'SupplierProduct.InUse', 'المورد عليه أمر شراء مفتوح.') : null);
      await press('فك الربط');
      expect(world.sent()).toEqual([]);
      await press('فك الربط', at('confirm-window')!);
      expect(world.sent()).toEqual(['DELETE /api/supplier-products/l2 null']);
      expect(words(root())).toContain('المورد عليه أمر شراء مفتوح.');
    });
  });

  describe('«المتغيرات»', () => {
    it('lists every variant with its balance and state, and a press opens it', async () => {
      world.items.find((i) => i.id === 'small')!.isActive = false;
      await open(MANAGER, 'chair', '?section=variants');
      expect(rows('item-variants')).toEqual([
        ['كرسي متحرك كبيرITM-LARGE', '1 قطعة', 'تحت حد الطلب'],
        ['كرسي متحرك صغيرITM-SMALL', '6 قطعة', 'موقوف'],
      ]);
      root().querySelector<HTMLElement>('[data-row-id="large"]')!.click();
      await settle();
      expect(url()).toBe('/inventory/items/large');
      expect(words(root())).toContain('متغير من كرسي متحرك');
    });

    it('new variants are made from here, only by who may create an item', async () => {
      await open(MANAGER, 'chair', '?section=variants');
      await press('متغيرات جديدة');
      expect(at('variants-dialog')).not.toBeNull();
      TestBed.resetTestingModule();
      await open(STOREKEEPER, 'chair', '?section=variants');
      expect(all('button').map(words)).not.toContain('متغيرات جديدة');
    });
  });

  describe('«البيانات»: what could be changed before still can', () => {
    it('the name, with the server\'s sentence when it is refused', async () => {
      await open(MANAGER, 'rice', '?section=data');
      world.answer = (req) => (req.method === 'PUT' ? refuse(409, 'Product.NameTaken', 'هذا الاسم مستخدم.') : null);
      await press('تعديل', at('item-data')!);
      await typed('اسم الصنف', 'أرز بلدي');
      await press('حفظ', at('item-edit-dialog')!);
      expect(world.sent()).toEqual(['PUT /api/inventory/items/rice {"nameAr":"أرز بلدي","itemGroupId":"food","stockUomId":"bag","description":null}']);
      expect(words(at('item-edit-dialog'))).toContain('هذا الاسم مستخدم.');
    });

    it('«حد الطلب» of a warehouse, a unit of the item, and an attribute', async () => {
      await open(MANAGER, 'rice', '?section=reorder');
      await press('تحديد حد الطلب', at('item-reorder')!);
      await typed('مخزن الفرع', '8', at('item-levels-dialog')!);
      await press('حفظ', at('item-levels-dialog')!);
      await press('إضافة وحدة', at('item-uoms')!);
      await typed('الوحدة', 'kg', at('item-unit-dialog')!);
      await typed('كم شيكارة فيها', '0.2');
      await press('حفظ', at('item-unit-dialog')!);
      await press('تعديل السمات', at('item-attributes')!);
      [...at('item-attributes-dialog')!.querySelectorAll('label')].find((l) => words(l) === 'المقاس')!.querySelector('input')!.click();
      await settle();
      await press('حفظ', at('item-attributes-dialog')!);
      expect(world.sent()).toEqual([
        'PUT /api/inventory/items/rice/reorder-levels {"warehouseId":"w2","minQty":8}',
        'POST /api/inventory/items/rice/uoms {"uomId":"kg","factor":0.2}',
        'POST /api/inventory/items/rice/attributes {"attributeId":"size"}',
      ]);
      expect(at('item-uom-test')).not.toBeNull();
    });

    it('is only read by a person who may not change it', async () => {
      await open(STOREKEEPER, 'rice', '?section=data');
      expect(words(at('item-data'))).toContain('مواد غذائية');
      expect([...at('item-window')!.querySelectorAll('button')].map(words)).toEqual(['احسب']);
    });
  });
});
