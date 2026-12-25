import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { KitchenStoreItem, KitchenStoreItemMovement, KitchenWarehouseItem, LineLeftover } from '@data/kitchen/models/kv2.model';
import { COOK as LINE_COOK, lineProviders, type LineWorld, MANAGER as LINE_MANAGER, newWorld, writes } from '../lines/line.fixture';
import { reader, screen, words } from '../meals-out/hand-out.fixture';
import { KitchenStoreTab } from './kitchen-store-tab';
import { SEES_LINES, STORE, storeItem } from './material-out.fixture';

const LEFTOVERS = '/api/kitchen/production-lines/leftovers';
const WAREHOUSES = '/api/kitchen/warehouses';
const SEES_STORE = 'Kitchen.Stock.View';
/** What the seeded roles hold of this tab (`KitchenRoleSeeder.cs`): both may also read the kitchen's warehouses. */
const COOK = [...LINE_COOK, 'Kitchen.Settings.View'];
const MANAGER = [...LINE_MANAGER, 'Kitchen.Settings.View'];

const RICE = storeItem({ itemId: 'i1', itemNameAr: 'أرز', qty: 10, attributed: 7, shared: 3, inTransit: 5, rate: 30, value: 300 });
const LENTILS = storeItem({ itemId: 'i2', itemNameAr: 'عدس', qty: 4, attributed: 4, shared: 0, rate: 50, value: 200 });
const OIL = storeItem({ itemId: 'i3', itemNameAr: 'زيت', qty: 6, attributed: 0, shared: 6, rate: 80, value: 480 });
/** Bought and not received: the store has none of it. */
const SALT = storeItem({ itemId: 'i4', itemNameAr: 'ملح', qty: 0, attributed: 0, shared: 0, inTransit: 2, rate: 0, value: 0 });
const ONIONS = storeItem({ itemId: 'i5', itemNameAr: 'بصل', qty: 9, attributed: 9, shared: 0 });
const hidden = (i: KitchenStoreItem): KitchenStoreItem => ({ ...i, rate: null, value: null });

const left = (over: Partial<LineLeftover> = {}, items: Partial<LineLeftover['items'][number]>[] = [{}]): LineLeftover => ({
  lineId: 'l1', number: 'KPO_0001', nameAr: 'غداء الجمعة', warehouseId: 'w1', warehouseNameAr: 'مخزن المطبخ', plannedDate: '2026-12-25', closedAtUtc: null,
  items: items.map((i) => ({ itemId: 'i1', itemNameAr: 'أرز', stockUomNameAr: 'كجم', qty: 2, ...i })), ...over,
});
const listed = (over: Partial<KitchenWarehouseItem> = {}): KitchenWarehouseItem => ({
  id: 'k1', warehouseId: 'w1', warehouseCode: 'WH_1', warehouseNameAr: 'مخزن المطبخ', warehouseIsActive: true, isDefault: true, sortOrder: 1, openLines: 0, ...over,
});
const BRANCH = listed({ id: 'k2', warehouseId: 'w2', warehouseNameAr: 'مخزن الفرع', isDefault: false, sortOrder: 2 });
const moved = (over: Partial<KitchenStoreItemMovement> = {}): KitchenStoreItemMovement => ({
  atUtc: '2026-12-24T09:00:00Z', lineId: 'l1', lineNumber: 'KPO_0001', kind: 'Received', qty: 5, value: 150, documentNumber: 'SE_000012', ...over,
});

describe('KitchenStoreTab: «المخزن»', () => {
  let harness: RouterTestingHarness;
  let w: LineWorld;
  /** What each warehouse holds; the first is the default. */
  let stores: Record<string, { nameAr: string; items: KitchenStoreItem[] }>;
  let leftovers: LineLeftover[];
  let warehouses: KitchenWarehouseItem[];
  const root = (): HTMLElement => harness.routeNativeElement!;
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    harness.detectChanges();
  };
  const page = reader(root, settle);
  const url = (): string => TestBed.inject(Router).url;
  const rows = (): HTMLElement[] => page.all<HTMLElement>('ams-list-frame [data-row-id]');
  const names = (): string[] => rows().map((r) => words(r.querySelector('strong')));
  const row = (name: string): HTMLElement => rows().find((r) => words(r.querySelector('strong')) === name)!;
  const cells = (name: string): string[] => [...row(name).querySelectorAll('td')].map(words);
  const lists = (): string[] => page.all('[data-testid^="ready-"]').map(words);
  const asked = (address: string): number => w.calls.filter((c) => c.url === address).length;
  const windows = (): number => page.all('[role="dialog"]').length;
  const choice = (): HTMLSelectElement | null => root().querySelector<HTMLSelectElement>('select[aria-label="مخزن المطبخ"]');
  const openItem = async (name: string): Promise<void> => {
    row(name).click();
    await settle();
  };

  beforeEach(() => {
    localStorage.clear();
    screen();
    stores = { w1: { nameAr: 'مخزن المطبخ', items: [RICE, LENTILS, OIL, SALT] } };
    leftovers = [left()];
    warehouses = [listed()];
  });
  afterEach(() => TestBed.resetTestingModule());

  async function open(held: readonly string[] = MANAGER, query = '', over: Partial<LineWorld> = {}): Promise<void> {
    TestBed.resetTestingModule();
    const costs = held.includes('Kitchen.Costing.View');
    w = newWorld({
      held,
      items: new Map(['i1', 'i2', 'i3', 'i4', 'i5'].map((id) => [id, { id, unitNameAr: 'كجم' }])),
      read: {
        [STORE]: (params) => {
          const id = params.get('warehouseId') ?? Object.keys(stores)[0];
          if (!id) return { storeWarehouseId: null, storeNameAr: null, items: [] };
          return { storeWarehouseId: id, storeNameAr: stores[id].nameAr, items: costs ? stores[id].items : stores[id].items.map(hidden) };
        },
        [LEFTOVERS]: () => leftovers,
        [WAREHOUSES]: () => warehouses,
        [`${STORE}/items/i1`]: (params) => ({
          itemId: 'i1', itemNameAr: 'أرز',
          movements: params.get('warehouseId') === 'w2' ? [moved({ documentNumber: 'SE_000099' })] : [moved(), moved({ kind: 'Consumed', qty: 3, value: null, documentNumber: null })],
        }),
        [`${STORE}/items/i4`]: () => ({ itemId: 'i4', itemNameAr: 'ملح', movements: [] }),
      },
      ...over,
    });
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'kitchen/supply', component: KitchenStoreTab }]), ...lineProviders(w)] });
    harness = await RouterTestingHarness.create(`/kitchen/supply?tab=store${query}`);
    await settle();
  }

  describe('the list', () => {
    it('has one row per item with its balance, what the lines hold, what is shared, on the way, and its value', async () => {
      await open();
      expect(page.all('thead th').map(words)).toEqual(['الصنف', 'الرصيد', 'مخصص للبنود', 'مشترك', 'في الطريق', 'القيمة', 'الإجراء']);
      expect(names()).toEqual(['أرز', 'زيت', 'عدس', 'ملح']);
      expect(cells('أرز').slice(1, 6)).toEqual(['10', '7', '3', '5', '300.00 ج.م.']);
      expect(cells('زيت')[0]).toContain('كجم');
      expect(words(page.byId('store-summary'))).toBe('مخزن المطبخ · قيمة الموجود 980.00 ج.م.');
    });

    it('a cook sees «—» for the value, never 0, and no total', async () => {
      await open(COOK);
      expect(cells('أرز')[5]).toBe('—');
      expect(cells('ملح')[5]).toBe('—');
      expect(words(page.byId('store-summary'))).toBe('مخزن المطبخ');
      expect(words(root())).not.toContain('ج.م');
    });

    it('its ready lists count their rows, and an item only on the way is not one with nothing shared', async () => {
      await open();
      expect(lists()).toEqual(['الكل 4', 'متبقٍ على بنود مغلقة 1', 'لا مشترك منها 1', 'في الطريق 2']);
      await page.press('لا مشترك منها 1');
      expect(names()).toEqual(['عدس']);
      expect(url()).toContain('part=none-shared');
      await page.press('في الطريق 2');
      expect(names()).toEqual(['أرز', 'ملح']);
      await page.press('متبقٍ على بنود مغلقة 1');
      expect(names()).toEqual(['أرز']);
      await page.press('الكل 4');
      expect(names()).toHaveLength(4);
      expect(url()).toBe('/kitchen/supply?tab=store');
    });

    it('opens on the list its address names, and is found by name', async () => {
      await open(MANAGER, '&part=on-the-way');
      expect(names()).toEqual(['أرز', 'ملح']);
      const search = root().querySelector<HTMLInputElement>('input[type="search"]')!;
      await page.type(search, 'ارز');
      expect(names()).toEqual(['أرز']);
      await page.type(search, 'سكر');
      expect(words(root())).toContain('لا يوجد صنف بهذا البحث.');
    });

    it('says so when it is empty, when no warehouse is the kitchen\'s, and when the read failed', async () => {
      stores['w1'].items = [];
      await open();
      expect(words(root())).toContain('لا أصناف في المخزن.');
      stores = {};
      warehouses = [];
      await open();
      expect(words(root())).toContain('لم يُضف مخزن للمطبخ بعد.');
      stores = { w1: { nameAr: 'مخزن المطبخ', items: [RICE] } };
      await open(MANAGER, '', { refuse: { [`GET ${STORE}`]: 'x' } });
      expect(words(root())).toContain('تعذّر تحميل المخزن.');
      w.refuse = {};
      await page.press('إعادة المحاولة');
      expect(names()).toEqual(['أرز']);
    });

    it('on a phone each item is a card with its button', async () => {
      screen(true);
      await open();
      expect(page.all('ams-list-frame table')).toEqual([]);
      expect(rows()).toHaveLength(4);
      expect(words(row('أرز'))).toContain('إرجاع للمخزن');
    });
  });

  describe('what is left on closed lines', () => {
    it('is said on the item, and «إرجاع للمخزن» opens the line on its filled rows', async () => {
      await open(COOK, '', { status: 'Produced', runCount: 1, retained: 2 });
      expect(cells('أرز')[0]).toContain('2 كجم متبقية على بند مغلق');
      expect(page.buttons().filter((b) => b === 'إرجاع للمخزن')).toHaveLength(1);
      await page.press('إرجاع للمخزن');
      expect(url()).toBe('/kitchen/supply?tab=store&open=l1');
      expect(windows()).toBe(1);
      expect(page.byId('line-step')!.getAttribute('data-step')).toBe('return');
      expect(writes(w)).toEqual([]);

      w.retained = 0;
      leftovers = [];
      stores['w1'].items = [{ ...RICE, attributed: 5, shared: 5 }];
      page.byId('line-main')!.querySelector('button')!.click();
      await settle();
      expect(writes(w).map((c) => c.body)).toEqual([{ items: [{ itemId: 'i1', qty: 2 }] }]);
      page.byId('drawer-close')!.click();
      await settle();
      expect(windows()).toBe(0);
      expect(cells('أرز').slice(1, 4)).toEqual(['10', '5', '5']);
      expect(lists()[1]).toBe('متبقٍ على بنود مغلقة 0');
      expect(page.buttons()).not.toContain('إرجاع للمخزن');
    });

    it('left on several lines: the button opens the item, where each line has its own', async () => {
      leftovers = [left(), left({ lineId: 'l2', number: 'KPO_0002', nameAr: 'غداء السبت' }, [{ qty: 1.5 }, { itemId: 'i2', itemNameAr: 'عدس' }])];
      await open(COOK, '', { status: 'Produced', runCount: 1, retained: 2 });
      expect(cells('أرز')[0]).toContain('3.5 كجم متبقية على بندين مغلقين');
      row('أرز').querySelector<HTMLElement>('button')!.click();
      await settle();
      const lines = page.all('[data-testid="store-item-left"] li');
      expect(lines.map((l) => words(l).replace(/إرجاع للمخزن$/, '').trim())).toEqual(['غداء الجمعةKPO_0001 · 2 كجم', 'غداء السبتKPO_0002 · 1.5 كجم']);
      lines[0].querySelector('button')!.click();
      await settle();
      expect(windows()).toBe(1);
      expect(page.byId('line-step')).not.toBeNull();
      // Closing the line gives the item back, with what is left now.
      leftovers = [leftovers[1]];
      page.byId('drawer-close')!.click();
      await settle();
      expect(page.all('[data-testid="store-item-left"] li')).toHaveLength(1);
    });

    it('is never another warehouse\'s, nor of a line with no warehouse', async () => {
      leftovers = [left({ lineId: 'l2', warehouseId: 'w2' }), left({ lineId: 'l3', warehouseId: null })];
      await open();
      expect(lists()[1]).toBe('متبقٍ على بنود مغلقة 0');
      expect(words(row('أرز'))).not.toContain('متبقية');
      expect(page.buttons()).not.toContain('إرجاع للمخزن');
    });

    it('who may not see the lines has no such list, note or button, nothing is asked, and the page works', async () => {
      await open(MANAGER.filter((p) => p !== SEES_LINES), '&part=leftovers&open=l1');
      expect(asked(LEFTOVERS)).toBe(0);
      expect(w.calls.filter((c) => c.url.startsWith('/api/kitchen/production-lines'))).toEqual([]);
      expect(lists()).toEqual(['الكل 4', 'لا مشترك منها 1', 'في الطريق 2']);
      expect(names()).toHaveLength(4);
      expect(words(row('أرز'))).not.toContain('متبقية');
      expect(page.buttons()).not.toContain('إرجاع للمخزن');
      expect(windows()).toBe(0);
    });

    it('who sees the lines and may not produce reads it without the button, and can open the line', async () => {
      await open([SEES_STORE, SEES_LINES]);
      expect(cells('أرز')[0]).toContain('متبقية على بند مغلق');
      expect(page.buttons()).not.toContain('إرجاع للمخزن');
      await openItem('أرز');
      expect(page.buttons()).not.toContain('إرجاع للمخزن');
      expect(page.all('[data-testid="store-item-left"] a').map((a) => a.getAttribute('href'))).toEqual(['/kitchen/lines/l1']);
    });

    it('a failed read is said, never shown as nothing left', async () => {
      await open(MANAGER, '', { refuse: { [`GET ${LEFTOVERS}`]: 'x' } });
      expect(names()).toHaveLength(4);
      expect(lists()[1]).toBe('متبقٍ على بنود مغلقة —');
      expect(words(root())).toContain('تعذّر معرفة المتبقي على البنود المغلقة.');
      await page.press('متبقٍ على بنود مغلقة —');
      expect(words(page.byId('kitchen-store-error'))).toContain('تعذّر');
      w.refuse = {};
      await page.press('إعادة المحاولة');
      expect(names()).toEqual(['أرز']);
    });
  });

  describe('the window of an item', () => {
    it('shows its figures and its movements, kept in the address', async () => {
      await open();
      await openItem('أرز');
      expect(url()).toBe('/kitchen/supply?tab=store&item=i1');
      expect(words(root().querySelector('.ams-drawer h2'))).toBe('أرز');
      expect(page.all('[data-testid="store-item-window"] dd').map(words)).toEqual(['10 كجم', '7 كجم', '3 كجم', '5 كجم', '30.00 ج.م.', '300.00 ج.م.']);
      const moves = page.all('[data-testid="store-item-moves"] tbody tr').map(words);
      expect(moves).toHaveLength(2);
      for (const text of ['استلام', 'KPO_0001', 'SE_000012', '24/12/2026', '5', '150.00 ج.م.']) expect(moves[0]).toContain(text);
      expect(moves[1]).toContain('استهلاك');
      expect(moves[1]).toContain('—');
      page.byId('drawer-close')!.click();
      await settle();
      expect([url(), windows()]).toEqual(['/kitchen/supply?tab=store', 0]);
    });

    it('has no price for what was never received, and «—» for money a cook may not see', async () => {
      await open(MANAGER, '&item=i4');
      expect(page.all('[data-testid="store-item-window"] dd').map(words).slice(3)).toEqual(['2 كجم', '—', '0.00 ج.م.']);
      expect(words(page.byId('store-item-window'))).toContain('لا حركات');
      await open(COOK, '&item=i1');
      expect(page.all('[data-testid="store-item-window"] dd').map(words).slice(4)).toEqual(['—', '—']);
    });

    it('a failed read of the movements is tried again', async () => {
      await open(MANAGER, '&item=i1', { refuse: { [`GET ${STORE}/items/i1`]: 'x' } });
      expect(words(page.byId('store-item-window'))).toContain('تعذّر تحميل الحركات.');
      w.refuse = {};
      await page.press('إعادة المحاولة');
      expect(page.all('[data-testid="store-item-moves"] tbody tr')).toHaveLength(2);
    });

    it('an item the store no longer has says so', async () => {
      stores['w1'].items = [OIL];
      await open(MANAGER, '&item=i1');
      expect(words(root().querySelector('.ams-drawer h2'))).toBe('أرز');
      expect(words(page.byId('store-item-window'))).toContain('ليس في هذا المخزن الآن.');
    });
  });

  describe('the choice of warehouse', () => {
    beforeEach(() => {
      stores['w2'] = { nameAr: 'مخزن الفرع', items: [{ ...RICE, qty: 1, attributed: 1, shared: 0, inTransit: 0 }, ONIONS] };
      warehouses = [listed(), BRANCH];
      leftovers = [left(), left({ lineId: 'l2', number: 'KPO_0002', warehouseId: 'w2' }, [{ itemId: 'i5', itemNameAr: 'بصل', qty: 4 }])];
    });

    it('shows with more than one, and the rows, the leftovers and the movements are then that warehouse\'s', async () => {
      await open();
      expect([...choice()!.options].map(words)).toEqual(['مخزن المطبخ', 'مخزن الفرع']);
      expect(choice()!.value).toBe('w1');
      expect(words(row('أرز'))).toContain('متبقية');
      await page.type(choice() as unknown as HTMLInputElement, 'w2');
      expect(url()).toBe('/kitchen/supply?tab=store&warehouse=w2');
      expect(names()).toEqual(['أرز', 'بصل']);
      expect(words(row('أرز'))).not.toContain('متبقية');
      expect(words(row('بصل'))).toContain('4 كجم متبقية على بند مغلق');
      await openItem('أرز');
      expect(words(page.byId('store-item-moves'))).toContain('SE_000099');
      page.byId('drawer-close')!.click();
      await settle();
      await page.type(choice() as unknown as HTMLInputElement, 'w1');
      expect(url()).toBe('/kitchen/supply?tab=store');
      expect(names()).toHaveLength(4);
    });

    it('is not there with one warehouse, nor for who may not read them: the default shows', async () => {
      warehouses = [listed()];
      await open();
      expect(choice()).toBeNull();
      warehouses = [listed(), BRANCH];
      await open([SEES_STORE], '&warehouse=w2');
      expect(asked(WAREHOUSES)).toBe(0);
      expect(choice()).toBeNull();
      expect(names()).toHaveLength(4);
    });

    it('an address opens its warehouse; one that is no longer the kitchen\'s opens the default', async () => {
      await open(MANAGER, '&warehouse=w2');
      expect(choice()!.value).toBe('w2');
      expect(names()).toEqual(['أرز', 'بصل']);
      expect(asked(STORE)).toBe(1);
      await open(MANAGER, '&warehouse=gone');
      expect(choice()!.value).toBe('w1');
      expect(names()).toHaveLength(4);
    });

    it('says so when the warehouses could not be read, and the default still shows', async () => {
      await open(MANAGER, '', { refuse: { [`GET ${WAREHOUSES}`]: 'x' } });
      expect(names()).toHaveLength(4);
      expect(words(root())).toContain('تعذّر تحميل مخازن المطبخ.');
      w.refuse = {};
      await page.press('إعادة المحاولة');
      expect(choice()).not.toBeNull();
    });
  });
});
