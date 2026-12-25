import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ORDER_ID, ORDER_URL, button, control, openOrderWindow, order, orderLine, type } from './order-window.fixture';

const MANAGE = 'Inventory.PurchaseOrders.Manage';
const RECEIVE_ENTRY = 'Inventory.StockEntries.Create';
const KITCHEN_RECEIVE = 'Kitchen.Purchases.Receive';

/** association_docs#97: the window is shared with the kitchen, whose steps moved into the rows. The inventory's did not. */
describe('PurchaseOrderDrawer on the inventory side stays as it was', () => {
  afterEach(() => TestBed.resetTestingModule());

  const actions = (): string[] => [...document.querySelectorAll('.doc-actions button')].map((b) => b.textContent!.trim());

  it('a new order is a draft without items: the store, the supplier and the notes', async () => {
    const { http, settle } = await openOrderWindow({ side: 'inventory', held: [MANAGE], order: null, stores: [{ id: 'w1', nameAr: 'المخزن الرئيسي' }] });
    expect(document.querySelector('[role="dialog"] h2')!.textContent).toBe('أمر شراء يدوي');
    expect(actions()).toEqual(['إنشاء المسودة']);
    type(control('ملاحظات (اختياري)'), 'عاجل');
    button('إنشاء المسودة')!.click();
    const sent = http.expectOne('/api/inventory/purchase-orders');
    expect(sent.request.body).toEqual({ warehouseId: 'w1', supplierId: null, notes: 'عاجل' });
    sent.flush({ id: ORDER_ID });
    await settle();
    http.expectOne(ORDER_URL);
  });

  it('a draft starts only after its confirmation, in a centred window', async () => {
    const { http, settle } = await openOrderWindow({ side: 'inventory', held: [MANAGE], order: order() });
    expect(document.querySelector('[role="dialog"] h2')!.textContent).toBe('PO_000042 · أمر شراء');
    expect(actions()).toEqual(['بدء التنفيذ', 'طباعة التقرير', 'إلغاء']);
    button('بدء التنفيذ')!.click();
    await settle();
    http.expectNone(`${ORDER_URL}/send`);
    const confirm = document.querySelector('.ams-dialog')!;
    expect(confirm.textContent).toContain('مورد الحبوب');
    button('بدء التنفيذ')!.click();
    expect(http.expectOne(`${ORDER_URL}/send`).request.method).toBe('PUT');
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
    expect(actions()).toEqual(['استلام في المخزن', 'طباعة التقرير', 'إلغاء']);
    const go = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    button('استلام في المخزن')!.click();
    expect(go).toHaveBeenCalledWith(['/inventory/documents/new'], { queryParams: { type: 'PurchaseReceipt', receiptKind: 'Purchase', purchaseOrderId: ORDER_ID } });
  });

  it('receiving into the kitchen is a window of its own, filled with what remains', async () => {
    const { http, settle } = await openOrderWindow({
      side: 'inventory', held: [MANAGE, KITCHEN_RECEIVE], order: order({ status: 'InProgress', lines: [orderLine({ receivedQuantity: 1, estimatedUnitCost: 30 })] }),
    });
    expect(actions()).toEqual(['استلام في المطبخ', 'طباعة التقرير', 'إلغاء']);
    expect(document.querySelector('input[type="number"]')).toBeNull();
    button('استلام في المطبخ')!.click();
    await settle();
    const dialog = document.querySelector('.ams-dialog')!;
    expect(control('كمية أرز', dialog).value).toBe('4');
    expect(control('سعر أرز', dialog).value).toBe('30');
    button('تأكيد الاستلام')!.click();
    expect(http.expectOne(`/api/kitchen/purchase-orders/${ORDER_ID}/receive`).request.body).toEqual({
      lines: [{ purchaseOrderLineId: 'l1', qty: 4, rate: 30, updatePrice: false }], notes: null,
    });
  });

  it('the total of a receipt is «—» while an item that arrived has no price; one that did not arrive hides nothing', async () => {
    const { settle } = await openOrderWindow({
      side: 'inventory', held: [MANAGE, KITCHEN_RECEIVE],
      order: order({ status: 'InProgress', lines: [orderLine({ estimatedUnitCost: 30 }), orderLine({ id: 'l2', productId: 'p2', productNameAr: 'زيت', quantity: 2, estimatedUnitCost: null })] }),
    });
    button('استلام في المطبخ')!.click();
    await settle();
    const dialog = document.querySelector('.ams-dialog')!;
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
    expect(actions()).toEqual(['إغلاق بما استُلم', 'طباعة التقرير']);
    button('إغلاق بما استُلم')!.click();
    await settle();
    type(document.querySelector('.ams-reason-dialog textarea')!, 'المورد توقف');
    button('إغلاق')!.click();
    await settle();
    expect(http.expectOne(`${ORDER_URL}/close-short`).request.body).toEqual({ reason: 'المورد توقف' });
  });
});
