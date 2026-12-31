import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastBus } from '@util/toast-bus';
import { ORDER_ID, ORDER_URL, button, control, onTop, openOrderWindow, order, orderLine, type } from './order-window.fixture';

const MANAGE = 'Inventory.PurchaseOrders.Manage';
const RECEIVE_ENTRY = 'Inventory.StockEntries.Create';
const KITCHEN_RECEIVE = 'Kitchen.Purchases.Receive';

const SAFE = 'انقطع الاتصال قبل وصول الرد. أعد المحاولة، ولن يتكرر الطلب.';
const SAVED = 'حُفظ هذا الطلب من قبل، ولم يتكرر. راجع السجل، ثم أعد الطلب إذا أردت طلبًا جديدًا.';
const MADE = 'انقطع الاتصال قبل وصول الرد، ثم تبيّن أن الاستلام سُجّل. لا حاجة إلى إعادة المحاولة.';
const MAYBE = 'انقطع الاتصال قبل وصول الرد، وقد يكون الاستلام سُجّل. راجع حالته قبل المحاولة مرة أخرى.';
const ALREADY = [{ title: 'Kitchen.RequestAlreadySaved', detail: SAVED, status: 409 }, { status: 409, statusText: 'Conflict' }] as const;

/** association_docs#241: the window is shared with the kitchen; the inventory's also has the date the goods are needed by, the
 * receipts, and the receipt of its own stock. */
describe('PurchaseOrderDrawer on the inventory side', () => {
  afterEach(() => TestBed.resetTestingModule());

  const main = (): HTMLElement => document.querySelector<HTMLElement>('[role="dialog"]')!;
  const actions = (): string[] => [...main().querySelectorAll('.ams-drawer__foot button:not([hidden] *)')].map((b) => b.textContent!.trim());


  it('is named by its supplier, and a draft is confirmed in one press with no window on top', async () => {
    const { http, settle } = await openOrderWindow({ side: 'inventory', held: [MANAGE], order: order() });
    expect(main().querySelector('h2')!.textContent).toBe('شراء من مورد الحبوب');
    expect(main().querySelector('[data-testid="drawer-head"]')!.textContent).toContain('PO_000042');
    expect(actions()).toEqual(['تأكيد الأمر', 'طباعة التقرير', 'تصدير', 'إلغاء الأمر']);
    button('تأكيد الأمر')!.click();
    expect(http.expectOne(`${ORDER_URL}/send`).request.method).toBe('PUT');
    await settle();
    expect(onTop()).toBeNull();
  });

  it('a draft takes and loses items', async () => {
    const { http, settle } = await openOrderWindow({ side: 'inventory', held: [MANAGE], order: order() });
    expect(button('+ إضافة صنف')).not.toBeNull();
    button('حذف')!.click();
    http.expectOne('/api/inventory/purchase-orders/lines/l1').flush(null);
    await settle();
    http.expectOne(ORDER_URL);
  });

  it('receiving into the store is the purchase receipt\'s page', async () => {
    await openOrderWindow({ side: 'inventory', held: [MANAGE, RECEIVE_ENTRY], order: order({ status: 'InProgress', toKitchen: false }) });
    expect(actions()).toEqual(['استلام', 'طباعة التقرير', 'تصدير', 'إلغاء الأمر']);
    const go = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    button('استلام')!.click();
    expect(go).toHaveBeenCalledWith(['/inventory/documents/new'], { queryParams: { type: 'PurchaseReceipt', receiptKind: 'Purchase', purchaseOrderId: ORDER_ID } });
  });

  it('receiving into the kitchen is a window of its own, filled with what remains', async () => {
    const { http, settle } = await openOrderWindow({
      side: 'inventory', held: [MANAGE, KITCHEN_RECEIVE], order: order({ status: 'InProgress', lines: [orderLine({ receivedQuantity: 1, estimatedUnitCost: 30 })] }),
    });
    expect(actions()).toEqual(['استلام في المطبخ', 'طباعة التقرير', 'تصدير', 'إلغاء الأمر']);
    expect(document.querySelector('input[type="number"]')).toBeNull();
    button('استلام في المطبخ')!.click();
    await settle();
    const dialog = onTop()!;
    expect(control('كمية أرز', dialog).value).toBe('4');
    expect(control('سعر أرز', dialog).value).toBe('30');
    button('تأكيد الاستلام')!.click();
    expect(http.expectOne(`/api/kitchen/purchase-orders/${ORDER_ID}/receive`).request.body).toEqual({
      lines: [{ purchaseOrderLineId: 'l1', qty: 4, rate: 30, updatePrice: false }], notes: null,
    });
  });

  describe('the one-time number of a receipt into the kitchen', () => {
    const rice = (receivedQuantity = 0) => [orderLine({ estimatedUnitCost: 30, receivedQuantity })];
    const RECEIPT = `/api/kitchen/purchase-orders/${ORDER_ID}/receive`;
    const opened = async () => {
      const shown = await openOrderWindow({ side: 'inventory', held: [MANAGE, KITCHEN_RECEIVE], order: order({ status: 'InProgress', lines: rice() }) });
      const start = async () => {
        button('استلام في المطبخ')!.click();
        await shown.settle();
        type(control('كمية أرز', dialog()!), '2');
        await shown.settle();
      };
      const receive = () => {
        button('تأكيد الاستلام')!.click();
        const request = shown.http.expectOne(RECEIPT);
        return { request, number: request.request.headers.get('Idempotency-Key') };
      };
      const reread = async (receivedQuantity: number) => {
        await shown.settle();
        shown.http.expectOne(ORDER_URL).flush(order({ status: 'InProgress', lines: rice(receivedQuantity) }));
        await shown.settle();
        await shown.settle();
      };
      await start();
      return { ...shown, start, receive, reread };
    };
    const dialog = onTop;
    const alert = () => dialog()?.querySelector('[role="alert"]')?.textContent?.trim();

    it('is kept after a lost answer, and is new when the window is opened again', async () => {
      const shown = await opened();
      const first = shown.receive();
      expect(first.number).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
      first.request.error(new ProgressEvent('error'));
      await shown.reread(0);
      expect(alert()).toBe(SAFE);
      const second = shown.receive();
      expect([second.number, second.request.request.body]).toEqual([first.number, first.request.request.body]);
      second.request.flush({ documentId: 'd1', number: 'PR_000009', lines: [] });
      await shown.reread(2);
      expect(dialog()).toBeNull();
      await shown.start();
      expect(shown.receive().number).not.toBe(first.number);
    });

    it('closes once the order shows the receipt, and says so', async () => {
      const shown = await opened();
      const first = shown.receive();
      first.request.error(new ProgressEvent('error'));
      await shown.reread(2);
      expect(dialog()).toBeNull();
      expect(document.querySelector('.inline-error')!.textContent!.trim()).toBe(MADE);
      await shown.start();
      expect(shown.receive().number).not.toBe(first.number);
    });

    it('its answer lost after the window was closed is a toast; after it was opened again, it is said there', async () => {
      const shown = await opened();
      const first = shown.receive();
      shown.fixture.componentRef.setInput('open', false);
      await shown.settle();
      first.request.error(new ProgressEvent('error'));
      await shown.settle();
      expect(TestBed.inject(ToastBus).messages().map((m) => m.text)).toEqual([MAYBE]);

      shown.fixture.componentRef.setInput('open', true);
      await shown.reread(0);
      await shown.start();
      const second = shown.receive();
      shown.fixture.componentRef.setInput('open', false);
      await shown.settle();
      shown.fixture.componentRef.setInput('open', true);
      await shown.reread(0);
      second.request.error(new ProgressEvent('error'));
      await shown.reread(0);
      expect(document.querySelector('.inline-error')!.textContent!.trim()).toBe(MAYBE);
    });

    it('a number that was used: the server\'s words, the order read again, what was typed kept, and a new number for a new press', async () => {
      const shown = await opened();
      const first = shown.receive();
      first.request.flush(...ALREADY);
      await shown.reread(2);
      expect([alert(), control('كمية أرز', dialog()!).value]).toEqual([SAVED, '2']);
      shown.http.expectNone(RECEIPT);
      expect(shown.receive().number).not.toBe(first.number);
    });
  });

  it('the total of a receipt is «—» while an item that arrived has no price; one that did not arrive hides nothing', async () => {
    const { settle } = await openOrderWindow({
      side: 'inventory', held: [MANAGE, KITCHEN_RECEIVE],
      order: order({ status: 'InProgress', lines: [orderLine({ estimatedUnitCost: 30 }), orderLine({ id: 'l2', productId: 'p2', productNameAr: 'زيت', quantity: 2, estimatedUnitCost: null })] }),
    });
    button('استلام في المطبخ')!.click();
    await settle();
    const dialog = onTop()!;
    const total = () => [...dialog.querySelectorAll('p')].find((p) => p.textContent!.includes('إجمالي الفاتورة'))!.querySelector('strong')!.textContent!.trim();
    expect(total()).toBe('—');
    type(control('كمية زيت', dialog), '0');
    await settle();
    expect(total()).toContain('150');
    type(control('كمية زيت', dialog), '2');
    type(control('سعر زيت', dialog), '10');
    await settle();
    expect(total()).toContain('170');
  });

  it('closing short and cancelling ask for a reason', async () => {
    const { http, settle } = await openOrderWindow({ side: 'inventory', held: [MANAGE], order: order({ status: 'PartiallyReceived' }) });
    expect(actions()).toEqual(['طباعة التقرير', 'تصدير', 'إغلاق بما استُلم']);
    button('إغلاق بما استُلم')!.click();
    await settle();
    type(onTop()!.querySelector('textarea')!, 'المورد توقف');
    button('إغلاق')!.click();
    await settle();
    expect(http.expectOne(`${ORDER_URL}/close-short`).request.body).toEqual({ reason: 'المورد توقف' });
  });

  /** What the window says of the order, by its label. */
  const fact = (label: string): string | undefined =>
    [...main().querySelectorAll('.deflist dt')].find((dt) => dt.textContent!.trim() === label)?.nextElementSibling?.textContent?.replace(/[\u2066-\u2069]/g, '').trim();
  const opened = (held: readonly string[], over: Record<string, unknown> = {}) => openOrderWindow({ side: 'inventory', held, order: order({ toKitchen: false, ...over }) });

  it('says when the goods are needed by, and that the day has passed while they are still to come', async () => {
    await opened([MANAGE], { status: 'InProgress', requestedDeliveryDate: '2026-01-05', isLate: true });
    expect(fact('مطلوب قبل')).toBe('05/01/2026');
    expect(main().querySelector('[data-testid="po-late"]')!.textContent!.replace(/[\u2066-\u2069]/g, '')).toContain('مضى موعد التوريد: 05/01/2026');
    TestBed.resetTestingModule();
    await opened([MANAGE], { status: 'Received', requestedDeliveryDate: '2026-01-05' });
    expect(main().querySelector('[data-testid="po-late"]')).toBeNull();
    TestBed.resetTestingModule();
    await opened([MANAGE], { status: 'InProgress' });
    expect(fact('مطلوب قبل')).toBe('—');
  });

  it('a draft whose day has passed says beside the date that it was not confirmed, not in red', async () => {
    await opened([MANAGE], { status: 'Draft', requestedDeliveryDate: '2026-01-05' });
    expect(fact('مطلوب قبل')).toBe('05/01/2026 فات موعده ولم يُؤكَّد');
    expect(main().querySelector('[data-testid="po-late"]')).toBeNull();
    TestBed.resetTestingModule();
    await opened([MANAGE], { status: 'Draft', requestedDeliveryDate: '2099-01-05' });
    expect(fact('مطلوب قبل')).toBe('05/01/2099');
  });

  it('a draft\'s date is typed, changed and cleared with its supplier and notes', async () => {
    const { http, settle } = await opened([MANAGE], { requestedDeliveryDate: '2027-01-05' });
    const save = async (text: string) => {
      button('تعديل البيانات')!.click();
      await settle();
      const date = control('مطلوب قبل (اختياري)');
      const was = date.value;
      type(date, text);
      date.dispatchEvent(new Event('change'));
      date.dispatchEvent(new Event('blur'));
      await settle();
      button('حفظ')!.click();
      const sent = http.expectOne((r) => r.method === 'PUT' && r.url === ORDER_URL);
      sent.flush(null);
      await settle();
      http.expectOne(ORDER_URL).flush(order({ toKitchen: false, requestedDeliveryDate: '2027-01-05' }));
      await settle();
      return [was, sent.request.body] as const;
    };
    expect(await save('20/01/2027')).toEqual(['05/01/2027', { warehouseId: 'w1', supplierId: 's1', notes: null, requestedDeliveryDate: '2027-01-20' }]);
    expect((await save(''))[1]).toEqual({ warehouseId: 'w1', supplierId: 's1', notes: null, requestedDeliveryDate: null });
  });

  describe('its receipts', () => {
    const READ = 'Inventory.StockEntries.View';
    const LIST = '/api/inventory/purchase-receipts';
    const receipt = (id: string, status: string, over: Record<string, unknown> = {}) => ({ id, number: `PR_${id}`, docType: 'PurchaseReceipt', status, postingDate: '2026-12-20', isReturn: false, ...over });
    const listed = (): string[] =>
      [...main().querySelectorAll('[data-testid="po-receipts"] [data-row-id]')].map((r) => [...r.querySelectorAll('td, th')].map((c) => c.textContent!.replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim()).join(' | '));

    it('are listed with their date and state, each leading to its document, and read again with the order', async () => {
      const { http, settle } = await opened([MANAGE, READ], { status: 'PartiallyReceived' });
      const read = http.expectOne((r) => r.url === LIST);
      expect([read.request.params.get('purchaseOrderId')]).toEqual([ORDER_ID]);
      read.flush([receipt('1', 'Submitted'), receipt('2', 'Draft'), receipt('3', 'Submitted', { isReturn: true })]);
      await settle();
      expect(listed()).toEqual(['PR_1 | استلام | 20/12/2026 | منفَّذ', 'PR_2 | استلام | 20/12/2026 | مسودة', 'PR_3 | مرتجع للمورد | 20/12/2026 | منفَّذ']);
      expect([...main().querySelectorAll('[data-testid="po-receipts"] a')].map((a) => a.getAttribute('href'))).toEqual(['/inventory/documents/1', '/inventory/documents/2', '/inventory/documents/3']);

      button('إغلاق بما استُلم')!.click();
      await settle();
      type(onTop()!.querySelector('textarea')!, 'نفد');
      button('إغلاق')!.click();
      await settle();
      http.expectOne(`${ORDER_URL}/close-short`).flush(null);
      await settle();
      http.expectOne(ORDER_URL).flush(order({ status: 'ClosedShort' }));
      await settle();
      http.expectOne((r) => r.url === LIST);
    });
  });

  it('an order closed with what arrived says why, and one that was confirmed says when; nothing says that finance approved it', async () => {
    await opened([MANAGE], { status: 'ClosedShort', cancelReason: 'نفد عند المورد', sentAtUtc: '2026-12-24T08:00:00Z' });
    expect(main().textContent).toContain('أُغلق الأمر بما استُلم — لا يُنتظر المزيد. السبب: نفد عند المورد');
    expect(fact('تاريخ التأكيد')).toBe('24/12/2026 10:00');
    expect(main().textContent).not.toContain('المالية');
  });

  it('who may write a receipt receives, though the order itself is not theirs to change', async () => {
    await opened([RECEIVE_ENTRY], { status: 'PartiallyReceived' });
    expect(actions()).toEqual(['استلام', 'طباعة التقرير', 'تصدير']);
  });

  it('a draft with no supplier says whose name it will be confirmed under', async () => {
    await opened([MANAGE], { supplierId: null, supplierNameAr: null });
    expect(main().querySelector('h2')!.textContent).toBe('أمر شراء بلا مورد');
    expect(main().querySelector('[data-testid="po-no-supplier"]')!.textContent).toContain('«الجمعية»');
  });

  it('goes to a file, whatever its state', async () => {
    const { http, settle } = await openOrderWindow({ side: 'inventory', held: [], order: order({ status: 'Cancelled' }) });
    button('تصدير')!.click();
    await settle();
    [...main().querySelectorAll('button')].find((b) => b.textContent!.trim().startsWith('بي دي إف'))!.click();
    expect(http.expectOne('/api/inventory/purchase-orders/export').request.body).toEqual({ ids: [ORDER_ID], format: 'pdf' });
  });
});
