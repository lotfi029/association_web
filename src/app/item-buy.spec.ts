import type { HttpRequest } from '@angular/common/http';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PURCHASE_ORDER_WINDOW } from '@core/kitchen/purchase-order-window';
import { itemsWorld, type ItemsWorld, MANAGER, ok, refuse, screen, words } from '@features/inventory/items/item.fixture';
import { ItemPage } from '@features/inventory/items/page/item-page';
// The windows' own chunks, loaded with this file: a test then times no download, only the window.
import '@features/kitchen-store/drawers/new-kitchen-order';
import '@features/kitchen-store/drawers/purchase-order-drawer';
import { purchaseOrderWindow } from './purchase-order-window';

@Component({ template: '' })
class Elsewhere {}

const ORDERS = '/api/inventory/purchase-orders';

/** association_docs#242: «شراء» on an item under «حد الطلب», from the item's own page to the order; only the wire is faked. */
describe('«شراء» from an item', () => {
  let world: ItemsWorld;
  let harness: RouterTestingHarness;

  beforeEach(() => {
    screen();
    world = itemsWorld();
  });
  afterEach(() => {
    screen();
    TestBed.resetTestingModule();
  });

  const settle = async (): Promise<void> => {
    for (let i = 0; i < 6; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r, 5));
    }
    harness.detectChanges();
  };
  async function open(id = 'rice', held: readonly string[] = MANAGER): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'inventory/items/:id', component: ItemPage }, { path: '**', component: Elsewhere }]),
        ...world.providers(held),
        { provide: PURCHASE_ORDER_WINDOW, useFactory: purchaseOrderWindow },
      ],
    });
    harness = await RouterTestingHarness.create(`/inventory/items/${id}`);
    await settle();
  }
  const page = (): HTMLElement => harness.routeNativeElement!;
  const form = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-testid="purchase-order-new"]');
  const press = async (text: string, within: ParentNode): Promise<void> => {
    const button = [...within.querySelectorAll('button')].find((b) => words(b) === text);
    if (!button) throw new Error(`no button «${text}» in ${[...within.querySelectorAll('button')].map(words).join(' | ')}`);
    button.click();
    await settle();
  };
  /** Waits for the window and the units of its items, as a person waits for them: a busy computer takes longer. */
  const filled = async (): Promise<void> => {
    await vi.waitFor(
      () => {
        harness.detectChanges();
        expect(lines().length).toBeGreaterThan(0);
      },
      { timeout: 10_000, interval: 10 },
    );
    await settle();
  };
  /** The main button of the item, not the one beside a warehouse. */
  const buy = async (): Promise<void> => {
    page().querySelector<HTMLElement>('[data-testid="item-buy"] button')!.click();
    await filled();
  };
  const field = (label: string, within: ParentNode = form()!): HTMLInputElement => {
    const l = [...within.querySelectorAll('label')].find((x) => words(x) === label);
    if (!l) throw new Error(`no field «${label}» in ${[...within.querySelectorAll('label')].map(words).join(' | ')}`);
    return document.querySelector<HTMLInputElement>(`[id="${l.htmlFor}"]`)!;
  };
  const chosen = (label: string, within?: ParentNode): string => words((field(label, within) as unknown as HTMLSelectElement).selectedOptions[0]);
  /** The supplier chosen, or '' for none. */
  const supplier = (): string => words(form()!.querySelector('ams-supplier-lookup-picker .ams-entity-picker__chosen span'));
  /** The items of the order: each with its quantity and unit. */
  const lines = (): string[][] =>
    [...form()!.querySelectorAll<HTMLElement>('[data-item-id]')].map((line) => [words(line.querySelector('strong')), field('الكمية', line).value, chosen('الوحدة', line)]);
  /** What the window says of the one item in it. */
  const says = (): string => words(form()!.querySelector('[data-testid="order-item-says"]'));
  const write = async (label: string, value: string): Promise<void> => {
    const input = field(label);
    input.value = value;
    input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input'));
    await settle();
  };
  const pick = write;
  const writes = (): HttpRequest<unknown>[] => world.calls.filter((c) => c.method !== 'GET');

  it('one press opens an order that is already filled: the warehouse with nothing on order, the preferred supplier, and what is short in the stock unit', async () => {
    await open();
    await buy();
    expect(chosen('يُستلم في')).toBe('مخزن الفرع');
    expect(supplier()).toBe('مؤسسة الأمل');
    expect(lines()).toEqual([['أرز مصري', '4', 'شيكارة (وحدة المخزون)']]);
    expect(writes()).toEqual([]);
  });

  it('the item says «مطلوب شراء» with the figure the order suggests, whole for a unit that takes no fractions', async () => {
    world.low = [{ ...world.low[1], minQty: 2.5 }];
    world.levels['rice'] = world.levels['rice'].map((l) => (l.warehouseId === 'w2' ? { ...l, minimum: 2.5, onOrder: 1 } : { ...l, minimum: 0, belowMinimum: false }));
    await open();
    expect(words(page().querySelector('[data-testid="item-balances"]'))).toContain('مخزن الفرعمطلوب شراء 3');
    await buy();
    expect(lines()[0][1]).toBe('3');
  });

  it('when what is on order covers the shortage the quantity is empty, and the window says so', async () => {
    world.low = [{ ...world.low[0], onOrder: 7 }];
    await open();
    await buy();
    expect(chosen('يُستلم في')).toBe('المخزن الرئيسي');
    expect(lines()).toEqual([['أرز مصري', '', 'شيكارة (وحدة المخزون)']]);
    expect(says()).toContain('الرصيد 5 · حد الطلب 12 · في أوامر مؤكدة 7');
    expect(says()).toContain('ما في الأوامر المؤكدة يغطي النقص. اكتب كمية إذا أردت شراء المزيد.');
  });

  it('a draft that already holds the item in that warehouse is named, and is not subtracted', async () => {
    world.answer = (req) => {
      if (req.method !== 'GET' || req.url !== ORDERS) return null;
      const p = req.params;
      const mine = p.get('status') === 'Draft' && p.get('itemId') === 'rice' && p.get('warehouseId') === 'w2';
      return ok(mine ? [{ id: 'd1', number: 'PO_000012' }, { id: 'd2', number: 'PO_000015' }] : []);
    };
    await open();
    await buy();
    expect(says()).toContain('هذا الصنف في مسودة لم تُؤكَّد: PO_000012، PO_000015. لم تُطرح كميتها.');
    expect(lines()[0][1]).toBe('4');
  });

  it('says so when the drafts could not be read', async () => {
    world.answer = (req) => (req.method === 'GET' && req.url === ORDERS ? refuse(500, 'x', 'x') : null);
    await open();
    await buy();
    expect(says()).toContain('تعذّر التحقق من المسودات التي فيها هذا الصنف.');
    expect(lines()[0][1]).toBe('4');
  });

  it('another warehouse has its own shortage, and what was typed stays', async () => {
    await open();
    await buy();
    await pick('يُستلم في', 'w1');
    expect(lines()).toEqual([['أرز مصري', '4', 'شيكارة (وحدة المخزون)']]); // 12 - 5 - 3
    expect(says()).toBe('الرصيد 5 · حد الطلب 12 · في أوامر مؤكدة 3');
    await write('الكمية', '9');
    await pick('يُستلم في', 'w2');
    expect(lines()[0][1]).toBe('9');
    expect(says()).toBe('الرصيد 0 · حد الطلب 4');
  });

  it('a warehouse where nothing is short keeps the item, with the quantity left to the person', async () => {
    world.warehouses.push({ id: 'w3', code: 'W3', nameAr: 'مخزن الملابس', isActive: true, isKitchenStore: false, canOperate: true });
    await open();
    await buy();
    await pick('يُستلم في', 'w3');
    expect(lines()).toEqual([['أرز مصري', '', 'شيكارة (وحدة المخزون)']]);
    expect(form()!.querySelector('[data-testid="order-item-says"]')).toBeNull();
  });

  it('another unit does not take over the number that was suggested in the stock unit', async () => {
    world.answer = (req) =>
      req.url === '/api/inventory/items/rice/uoms' ? ok([{ uomId: 'bag', nameAr: 'شيكارة', factor: 1, source: 'Stock' }, { uomId: 'pallet', nameAr: 'طبلية', factor: 50, source: 'Item' }]) : null;
    await open();
    await buy();
    await pick('الوحدة', 'pallet');
    expect(lines()).toEqual([['أرز مصري', '', 'طبلية (= 50)']]);
    await write('الكمية', '2');
    await pick('الوحدة', 'bag');
    expect(lines()[0][1]).toBe('2');
  });

  describe('the supplier', () => {
    const suppliers = (rows: readonly (readonly [string, string, boolean])[]) => ok(rows.map(([id, nameAr, isActive]) => ({ id, nameAr, supplierType: 'Vendor', isActive })));

    it('a preferred one that is stopped is not filled in: the order would be refused', async () => {
      world.answer = (req) => (req.url === '/api/suppliers' ? suppliers([['s1', 'شركة النور', true], ['s2', 'مؤسسة الأمل', false]]) : null);
      await open();
      await buy();
      expect(supplier()).toBe('');
      expect(lines()[0][1]).toBe('4');
    });

    it('a variant with none of its own takes the preferred one of its item', async () => {
      world.answer = (req) => (req.url === '/api/supplier-products/by-product/large' ? ok([]) : null);
      await open('large');
      await buy();
      expect(lines()).toEqual([['كرسي متحرك كبير', '2', 'شيكارة (وحدة المخزون)']]);
      expect(supplier()).toBe('مؤسسة الأمل');
      expect(world.asked('GET /api/supplier-products/by-product/chair')).toHaveLength(1);
    });

    it('one the person took away does not come back with another warehouse', async () => {
      await open();
      await buy();
      form()!.querySelector<HTMLElement>('.ams-entity-picker__clear')!.click();
      await settle();
      await pick('يُستلم في', 'w1');
      expect(supplier()).toBe('');
    });

    it('is left empty, with no refused call, for who may not read who supplies what', async () => {
      await open('rice', MANAGER.filter((p) => p !== 'Inventory.SupplierProducts.View'));
      await buy();
      expect(supplier()).toBe('');
      expect(world.calls.filter((c) => c.url.startsWith('/api/supplier-products'))).toEqual([]);
    });
  });

  describe('the order is written only when the person confirms', () => {
    const draft = { id: 'made', number: 'PO_000042', warehouseId: 'w2', warehouseNameAr: 'مخزن الفرع', supplierId: 's2', supplierNameAr: 'مؤسسة الأمل', source: 'Manual', status: 'InProgress', notes: null, createdAtUtc: '2026-12-24T08:00:00Z', lines: [], toKitchen: false, requestedDeliveryDate: null };
    const sent = (): string[] => world.sent();
    const window = (): string => words([...document.querySelectorAll('[role="dialog"]')].at(-1));
    const arrives = (text: string): Promise<void> =>
      vi.waitFor(
        () => {
          harness.detectChanges();
          expect(window()).toContain(text);
        },
        { timeout: 10_000, interval: 10 },
      );

    it('«إلغاء» asks nothing when nothing was changed, and leaves nothing behind', async () => {
      await open();
      await buy();
      await press('إلغاء', form()!);
      expect(form()).toBeNull();
      expect(writes()).toEqual([]);
    });

    it('«تأكيد الأمر» writes the header, the item and the confirmation, then the order opens', async () => {
      world.answer = (req) => (req.method === 'GET' && req.url === `${ORDERS}/made` ? ok(draft) : null);
      await open();
      await buy();
      const before = world.asked('GET /api/inventory/reports/low-stock').length;
      await press('تأكيد الأمر', form()!);
      await arrives('PO_000042');
      expect(sent()).toEqual([
        `POST ${ORDERS} {"warehouseId":"w2","supplierId":"s2","notes":null,"requestedDeliveryDate":null}`,
        `POST ${ORDERS}/made/lines {"productId":"rice","quantity":4,"notes":null,"uomId":"bag"}`,
        `PUT ${ORDERS}/made/send {}`,
      ]);
      expect(form()).toBeNull();
      // The item behind it says what is on order now.
      expect(world.asked('GET /api/inventory/reports/low-stock').length).toBeGreaterThan(before);
    });

    it('a refused item leaves a draft, and its window says what is missing in the server\'s words', async () => {
      world.answer = (req) =>
        req.method === 'GET' && req.url === `${ORDERS}/made` ? ok({ ...draft, status: 'Draft' }) : req.url === `${ORDERS}/made/lines` ? refuse(409, 'x', 'الصنف موقوف.') : null;
      await open();
      await buy();
      await press('تأكيد الأمر', form()!);
      await arrives('PO_000042');
      expect(window()).toContain('حُفظ الأمر مسودة ولم يُضف إليه — أرز مصري: الصنف موقوف.');
    });

    it('an empty quantity is asked for before anything is sent', async () => {
      world.low = [{ ...world.low[0], onOrder: 7 }];
      await open();
      await buy();
      await press('تأكيد الأمر', form()!);
      expect(words(form())).toContain('الكمية مطلوبة.');
      expect(writes()).toEqual([]);
    });
  });
});
