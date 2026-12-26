import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COOK, MANAGER, lineProviders, newWorld, orderLine, writes, type LineWorld } from './line.fixture';
import { KitchenLineWindow } from './line-window';

const LINE = '/api/kitchen/production-lines/l1';
const BUY = `${LINE}/purchase-order`;
const RECEIPT = '/api/kitchen/purchase-orders/po1/receive';
const VIEW = 'Kitchen.Production.View';
const SUBMIT = 'Kitchen.MaterialRequests.Submit';
const RECEIVE = 'Kitchen.Purchases.Receive';
const onTheWay = [{ id: 'po1', number: 'PO_1', status: 'InProgress' }];

/** association_docs#91: a line's materials are bought and received inside «الآن», with no window of their own. */
describe('buying and receiving inside a line', () => {
  let fixture: ComponentFixture<KitchenLineWindow>;
  let w: LineWorld;

  beforeEach(() => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  });
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  const settle = async () => {
    for (let i = 0; i < 5; i++) {
      fixture.detectChanges();
      if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0);
      else await new Promise((r) => setTimeout(r));
    }
    fixture.detectChanges();
  };
  async function open(world: Partial<LineWorld>, inputs: Record<string, unknown> = {}): Promise<void> {
    w = newWorld({ status: 'AwaitingMaterials', ...world });
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...lineProviders(w)] });
    fixture = TestBed.createComponent(KitchenLineWindow);
    fixture.componentRef.setInput('lineId', 'l1');
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    await settle();
  }

  const el = () => fixture.nativeElement as HTMLElement;
  const byId = (id: string) => el().querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const text = (node: Element | null) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
  const main = () => text(byId('line-main'));
  const mainDisabled = () => byId('line-main')!.querySelector('button')!.disabled;
  const step = () => byId('line-step')!.getAttribute('data-step');
  const dialogs = () => el().querySelectorAll('[role="dialog"]').length;
  const alert = () => text([...el().querySelectorAll('[role="alert"]')].find((a) => !a.closest('[hidden]')) ?? null);
  const click = async (node: HTMLElement | null) => {
    (node!.querySelector('button') ?? node!).click();
    await settle();
  };
  const choose = (id: string) => click(el().querySelector<HTMLElement>(`[data-action-id="${id}"]`));
  const row = (name: string) => [...el().querySelectorAll<HTMLElement>(`[role="group"][aria-label="${name}"]`)].find((r) => !r.closest('[hidden]')) ?? null;
  const control = (label: string, root: ParentNode = el()) => {
    const found = [...root.querySelectorAll('label')].find((l) => text(l) === label && !l.closest('[hidden]'));
    return found ? root.querySelector<HTMLInputElement>(`#${found.getAttribute('for')}`) : null;
  };
  const type = async (input: HTMLInputElement | null, value: string) => {
    input!.value = value;
    input!.dispatchEvent(new Event(input!.tagName === 'SELECT' ? 'change' : 'input'));
    await settle();
  };

  describe('buying what is short', () => {
    it('shows the rows filled with quantities and prices, in the window itself', async () => {
      await open({ toBuy: 3 });
      expect([dialogs(), step(), main()]).toEqual([1, 'buy', 'شراء المواد']);
      expect(control('الكمية', row('أرز')!)!.value).toBe('3');
      expect(control('سعر الوحدة (اختياري)', row('أرز')!)!.value).toBe('30');
    });

    it('one click creates the order and starts it, then shows what the API has reached', async () => {
      await open({ toBuy: 3, held: COOK });
      await type(control('الكمية', row('أرز')!), '4');
      await type(control('سعر الوحدة (اختياري)', row('أرز')!), '31.5');
      w.orders = [{ id: 'po1', number: null, status: 'Pending' }];
      await click(byId('line-main'));
      expect(writes(w)).toMatchObject([
        {
          method: 'POST',
          url: BUY,
          body: { purchaseOrderId: null, fundId: 'f1', supplierId: null, requestedDeliveryDate: null, notes: null, sendForApproval: true, items: [{ itemId: 'i1', quantity: 4, uomId: null, unitPrice: 31.5, lineId: 'l1' }] },
        },
      ]);
      expect([step(), main(), dialogs()]).toEqual(['ordering', null, 1]);
    });

    it('looks again by itself until the store has made the order', async () => {
      vi.useFakeTimers();
      await open({ orders: [{ id: 'po1', number: null, status: 'Pending' }] });
      expect(step()).toBe('ordering');
      w.orders = onTheWay;
      await vi.advanceTimersByTimeAsync(2000);
      await settle();
      expect([step(), main()]).toEqual(['receive', 'استلام']);
      const reads = w.calls.length;
      await vi.advanceTimersByTimeAsync(10000);
      expect(w.calls.length).toBe(reads);
    });

    it('a cook sees no price, only a place to write one', async () => {
      await open({ toBuy: 3, held: COOK });
      expect(control('سعر الوحدة (اختياري)', row('أرز')!)!.value).toBe('');
      await click(byId('line-main'));
      expect(writes(w)).toMatchObject([{ body: { items: [{ unitPrice: null }] } }]);
    });

    it('a refusal shows the server\'s sentence and keeps what was typed', async () => {
      await open({ toBuy: 3, refuse: { [`POST ${BUY}`]: 'المورد موقوف.' } });
      await type(control('الكمية', row('أرز')!), '4');
      await click(byId('line-main'));
      expect(alert()).toBe('المورد موقوف.');
      expect(control('الكمية', row('أرز')!)!.value).toBe('4');
      expect([main(), mainDisabled()]).toEqual(['شراء المواد', false]);
    });

    it('a wrong row is said in words, and nothing is sent', async () => {
      await open({ toBuy: 3 });
      await type(control('الكمية', row('أرز')!), '0');
      await click(byId('line-main'));
      expect(alert()).toBe('أدخل كمية «أرز» أكبر من صفر.');
      expect(writes(w)).toEqual([]);
    });

    it('a price with more than two decimals is refused in its row, and nothing is sent', async () => {
      await open({ toBuy: 3 });
      await type(control('سعر الوحدة (اختياري)', row('أرز')!), '31.505');
      await click(byId('line-main'));
      expect(text(row('أرز')!.querySelector('[role="alert"]'))).toBe('اكتب سعر «أرز» برقمين بعد العلامة العشرية على الأكثر.');
      expect(writes(w)).toEqual([]);
    });

    it('without Kitchen.MaterialRequests.Submit it says what is short, with no field and no button', async () => {
      await open({ toBuy: 3, held: [VIEW, RECEIVE] });
      expect(main()).toBeNull();
      expect(row('أرز')).toBeNull();
      expect(text(byId('line-step'))).toContain('أرز');
    });

    it('a card\'s «شراء المواد» opens on the rows and sends nothing by itself', async () => {
      await open({ toBuy: 3 }, { startAction: 'purchase' });
      expect(row('أرز')).not.toBeNull();
      expect(writes(w)).toEqual([]);
    });

    it('a ready line is bought for from «المزيد», in «الآن» with the one main button', async () => {
      await open({ status: 'Ready' });
      expect(main()).toBe('بدء الإنتاج');
      await choose('purchase');
      expect([dialogs(), main()]).toEqual([1, 'شراء المواد']);
      expect(el().querySelectorAll('[data-testid="line-main"]').length).toBe(1);
      await click(byId('line-buying-back'));
      expect(main()).toBe('بدء الإنتاج');
      expect(writes(w)).toEqual([]);
    });
  });

  describe('adding to an order that is still a draft', () => {
    const draft = { id: 'po7', number: 'PO_7', status: 'Draft', supplierId: 's2', supplierNameAr: 'شركة الوادي', orderedQuantity: 10 };
    const chooseDraft = async () => {
      await click(byId('purchase-more'));
      await type(control('أمر الشراء'), 'po7');
    };

    it('the button says so, and the order is not started: it may hold what others asked for', async () => {
      await open({ toBuy: 3, drafts: [draft] });
      await chooseDraft();
      expect(main()).toBe('إضافة إلى أمر الشراء');
      await click(byId('line-main'));
      expect(writes(w)).toMatchObject([{ url: BUY, body: { purchaseOrderId: 'po7', sendForApproval: false } }]);
    });

    it('the order can be started once the items are in it, not before', async () => {
      vi.useFakeTimers();
      await open({ toBuy: 3, drafts: [draft], reply: { [`POST ${BUY}`]: { purchaseOrderId: 'po7', appended: true, lines: [{ lineId: 'l1', itemId: 'i1', quantity: 3 }] } } });
      await chooseDraft();
      w.orders = [{ id: 'po7', number: 'PO_7', status: 'Draft' }];
      w.order = { lines: [orderLine({ quantity: 10 })] };
      await click(byId('line-main'));
      expect([step(), main()]).toEqual(['start-order', null]);
      w.order = { lines: [orderLine({ quantity: 13 })] };
      await vi.advanceTimersByTimeAsync(2000);
      await settle();
      expect(main()).toBe('بدء التنفيذ');
    });
  });

  describe('starting a draft order', () => {
    const waiting = [{ id: 'po1', number: 'PO_1', status: 'Draft' }];

    it('is one click, and the rows to receive come next', async () => {
      await open({ orders: waiting, held: COOK });
      expect(main()).toBe('بدء التنفيذ');
      w.orders = onTheWay;
      await click(byId('line-main'));
      expect(writes(w).map((c) => [c.method, c.url])).toEqual([['PUT', '/api/inventory/purchase-orders/po1/send']]);
      expect([step(), main()]).toEqual(['receive', 'استلام']);
      expect(row('أرز')).not.toBeNull();
    });

    it('an order typed by hand is started by who manages orders, so a cook gets no button to be refused by', async () => {
      const byHand = { source: 'Manual', kitchenRaised: false };
      await open({ orders: waiting, held: COOK, order: byHand });
      expect(main()).toBeNull();
      expect(text(byId('line-step'))).toContain('PO_1');
      TestBed.resetTestingModule();
      await open({ orders: waiting, held: [...COOK, 'Kitchen.Purchases.Manage'], order: byHand });
      expect(main()).toBe('بدء التنفيذ');
    });

    it('an order for a warehouse outside the kitchen is not the kitchen manager\'s to start, whoever raised it', async () => {
      const held = [VIEW, 'Kitchen.Purchases.Manage'];
      for (const order of [{ source: 'Manual', kitchenRaised: false, toKitchen: false }, { toKitchen: false }]) {
        await open({ orders: waiting, held, order });
        expect(main()).toBeNull();
        expect(text(byId('line-step'))).toContain('ليس من مخازن المطبخ');
        TestBed.resetTestingModule();
      }
      // The kitchen starts what it raised, wherever it goes.
      await open({ orders: waiting, held: COOK, order: { toKitchen: false } });
      expect(main()).toBe('بدء التنفيذ');
    });

    it('who manages the inventory\'s orders starts one for a warehouse of theirs only', async () => {
      const held = [VIEW, 'Inventory.PurchaseOrders.Manage'];
      const order = { source: 'Manual', kitchenRaised: false, toKitchen: false, warehouseId: 'w9' };
      const scope = (canOperate: boolean) => ({ '/api/inventory/warehouses/mine': () => ({ hasAll: true, canOperateAll: false, warehouses: [{ id: 'w9', code: 'W9', nameAr: 'المخزن الرئيسي', canOperate }] }) });
      await open({ orders: waiting, held, order, read: scope(true) });
      expect(main()).toBe('بدء التنفيذ');
      TestBed.resetTestingModule();
      await open({ orders: waiting, held, order, read: scope(false) });
      expect(main()).toBeNull();
    });
  });

  describe('receiving', () => {
    it('shows the order\'s rows, filled, with the supplier\'s name and no window', async () => {
      await open({ orders: onTheWay });
      expect([dialogs(), step(), main()]).toEqual([1, 'receive', 'استلام']);
      expect(text(byId('line-step'))).toContain('شركة الوادي');
      expect(text(row('أرز'))).toContain('الباقي 5 كجم');
      expect([control('المستلم', row('أرز')!)!.value, control('السعر', row('أرز')!)!.value]).toEqual(['5', '30']);
    });

    it('a partial receipt leaves the rest open', async () => {
      await open({ orders: onTheWay, held: COOK, reply: { [`POST ${RECEIPT}`]: { documentId: 'd1', number: 'PR_9', lines: [] } } });
      await type(control('المستلم', row('أرز')!), '3');
      await type(control('السعر', row('أرز')!), '31');
      row('أرز')!.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
      w.orders = [{ ...onTheWay[0], status: 'PartiallyReceived' }];
      w.order = { lines: [orderLine({ receivedQuantity: 3 })] };
      await click(byId('line-main'));
      expect(writes(w)).toMatchObject([{ method: 'POST', url: RECEIPT, body: { lines: [{ purchaseOrderLineId: 'pl1', qty: 3, rate: 31, updatePrice: true }], notes: null } }]);
      expect(main()).toBe('استلام');
      expect(control('المستلم', row('أرز')!)!.value).toBe('2');
    });

    it('sends the supplier\'s invoice with the receipt', async () => {
      await open({ orders: onTheWay });
      const invoice = new File(['x'], 'invoice.pdf', { type: 'application/pdf' });
      const chooser = el().querySelector<HTMLInputElement>('ams-receive-rows input[type="file"]')!;
      Object.defineProperty(chooser, 'files', { value: [invoice] });
      chooser.dispatchEvent(new Event('change'));
      await settle();
      await click(byId('line-main'));
      const sent = writes(w)[0].body as FormData;
      expect((sent.get('file') as File).name).toBe('invoice.pdf');
      expect(JSON.parse(sent.get('payload') as string).lines).toEqual([{ purchaseOrderLineId: 'pl1', qty: 5, rate: 30, updatePrice: false }]);
    });

    it('refuses more than was ordered in words, and sends nothing', async () => {
      await open({ orders: onTheWay });
      await type(control('المستلم', row('أرز')!), '6');
      await click(byId('line-main'));
      expect(alert()).toBe('كمية «أرز» أكبر من الباقي في الأمر (5 كجم).');
      expect(writes(w)).toEqual([]);
    });

    it('a refusal shows the server\'s sentence and keeps what was typed', async () => {
      await open({ orders: onTheWay, refuse: { [`POST ${RECEIPT}`]: 'المخزن مقفل للجرد.' } });
      await type(control('المستلم', row('أرز')!), '4');
      await click(byId('line-main'));
      expect(alert()).toBe('المخزن مقفل للجرد.');
      expect(control('المستلم', row('أرز')!)!.value).toBe('4');
    });

    it('what is still short shows under the rows, and buying it takes the place of receiving', async () => {
      await open({ orders: onTheWay, toBuy: 2 });
      const rows = el().querySelector('ams-receive-rows')!;
      expect(rows.compareDocumentPosition(byId('line-still-short')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      await type(control('المستلم', row('أرز')!), '4');
      await click(byId('line-buy-rest'));
      expect([main(), dialogs()]).toEqual(['شراء المواد', 1]);
      expect(control('الكمية', row('أرز')!)!.value).toBe('2');
      await click(byId('line-main'));
      expect(writes(w).map((c) => c.url)).toEqual([BUY]);
      // Back at receiving, with what was typed there.
      expect(main()).toBe('استلام');
      expect(control('المستلم', row('أرز')!)!.value).toBe('4');
    });

    it('the order bought for the rest does not take the place of the one being received', async () => {
      const first = { ...onTheWay[0], submittedAtUtc: '2026-12-25T09:00:00Z' };
      await open({ orders: [first], toBuy: 2 });
      await type(control('المستلم', row('أرز')!), '4');
      await click(byId('line-buy-rest'));
      w.orders = [{ id: 'po2', number: 'PO_2', status: 'InProgress', submittedAtUtc: '2026-12-25T10:00:00Z' }, first];
      w.read['/api/inventory/purchase-orders/po2'] = () => ({ id: 'po2', number: 'PO_2', status: 'InProgress', toKitchen: true, kitchenLineId: 'l1', lines: [orderLine({ id: 'pl2', productId: 'i2', productNameAr: 'زيت' })] });
      await click(byId('line-main'));
      expect([step(), main()]).toEqual(['receive', 'استلام']);
      expect(row('زيت')).toBeNull();
      expect(control('المستلم', row('أرز')!)!.value).toBe('4');
    });

    it('a receipt that has not reached the line yet is waited for, never offered to be bought again', async () => {
      await open({ toBuy: 5, orders: [{ id: 'po1', number: 'PO_1', status: 'Received', requestStatus: 'Submitted' }] });
      expect([step(), main()]).toEqual(['ordering', null]);
      expect(text(byId('line-step'))).toContain('وصلت المواد');
      expect(row('أرز')).toBeNull();
      w.status = 'Ready';
      await click(byId('line-look-again'));
      expect(main()).toBe('بدء الإنتاج');
    });

    it('without Kitchen.Purchases.Receive it says what is coming, with no field and no button', async () => {
      await open({ orders: onTheWay, held: [VIEW, SUBMIT] });
      expect(main()).toBeNull();
      expect(el().querySelector('ams-receive-rows')).toBeNull();
      expect(text(byId('line-step'))).toContain('PO_1');
      expect(w.calls.map((c) => c.url)).not.toContain('/api/inventory/purchase-orders/po1');
    });

    it('an order that cannot be read says so and can be tried again', async () => {
      await open({ orders: onTheWay, refuse: { 'GET /api/inventory/purchase-orders/po1': 'x' } });
      expect(main()).toBeNull();
      w.refuse = {};
      await click(byId('load-retry'));
      expect(main()).toBe('استلام');
    });

    it('shows no id to a cook or a manager', async () => {
      for (const held of [COOK, MANAGER]) {
        await open({ held, orders: onTheWay, toBuy: 2 });
        expect(el().textContent).not.toMatch(/\b(l1|i1|f1|w1|s2|po1|pl1|kg)\b/);
        TestBed.resetTestingModule();
      }
    });
  });
});
