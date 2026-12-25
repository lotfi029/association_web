import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ORDER_ID, ORDER_URL, button, control, openOrderWindow, order, orderLine, refusal, type } from './order-window.fixture';

const MANAGE = 'Kitchen.Purchases.Manage';
const RECEIVE = 'Kitchen.Purchases.Receive';
const SUBMIT = 'Kitchen.MaterialRequests.Submit';
const RECEIPT = `/api/kitchen/purchase-orders/${ORDER_ID}/receive`;

/** association_docs#97: on the kitchen side every step happens inside the order's one window. */
describe('PurchaseOrderDrawer on the kitchen side', () => {
  afterEach(() => TestBed.resetTestingModule());

  const windows = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')];
  const foot = (): string[] => [...windows()[0].querySelectorAll('.ams-drawer__foot button')].map((b) => b.textContent!.trim());
  const alert = (): string | undefined => windows()[0].querySelector('[role="alert"]')?.textContent?.trim();
  const kitchen = (held: readonly string[], over: Record<string, unknown> = {}) => openOrderWindow({ side: 'kitchen', held, order: order(over) });

  it('is named by its supplier, with its number and status under it', async () => {
    await kitchen([MANAGE], { status: 'InProgress' });
    const head = windows()[0].querySelector('[data-testid="drawer-head"]')!;
    expect(head.querySelector('h2')!.textContent).toBe('شراء من مورد الحبوب');
    expect(head.textContent).toContain('PO_000042');
    expect(head.textContent).toContain('قيد التنفيذ');
  });

  it.each([
    ['Draft', [MANAGE, RECEIVE], ['بدء التنفيذ', 'طباعة التقرير', 'إلغاء الأمر']],
    ['InProgress', [MANAGE, RECEIVE], ['استلام', 'طباعة التقرير', 'إلغاء الأمر']],
    ['PartiallyReceived', [MANAGE, RECEIVE], ['استلام', 'طباعة التقرير', 'إغلاق بما استُلم']],
    ['Received', [MANAGE, RECEIVE], ['طباعة التقرير']],
    ['ClosedShort', [MANAGE, RECEIVE], ['طباعة التقرير']],
    ['Cancelled', [MANAGE, RECEIVE], ['طباعة التقرير']],
    // The cook receives, and neither starts, cancels nor closes an order typed by hand.
    ['Draft', [RECEIVE, SUBMIT], ['طباعة التقرير']],
    ['InProgress', [RECEIVE, SUBMIT], ['استلام', 'طباعة التقرير']],
    ['PartiallyReceived', [RECEIVE, SUBMIT], ['استلام', 'طباعة التقرير']],
  ])('%s for %j offers %j', async (status, held, buttons) => {
    await kitchen(held, { status });
    expect(foot()).toEqual(buttons);
  });

  it('starts in one click, with no window on top', async () => {
    const { http, settle } = await kitchen([MANAGE]);
    expect(windows()[0].textContent).toContain('لم يبدأ التنفيذ بعد');
    button('بدء التنفيذ')!.click();
    http.expectOne(`${ORDER_URL}/send`).flush(null);
    await settle();
    expect(windows()).toHaveLength(1);
    http.expectOne(ORDER_URL).flush(order({ status: 'InProgress' }));
    await settle();
    expect(windows()[0].textContent).not.toContain('لم يبدأ التنفيذ بعد');
  });

  it('cannot start without items', async () => {
    await kitchen([MANAGE], { lines: [] });
    expect(button('بدء التنفيذ')!.disabled).toBe(true);
  });

  it('receives in the order\'s rows; a partial receipt leaves the rest open', async () => {
    const lines = [orderLine({ estimatedUnitCost: 30 }), orderLine({ id: 'l2', productNameAr: 'زيت', quantity: 2, estimatedUnitCost: 80 })];
    const { fixture, http, settle } = await kitchen([RECEIVE], { status: 'InProgress', lines });
    const changed = vi.fn();
    fixture.componentInstance.changed.subscribe(changed);
    const rice = windows()[0].querySelector('[role="group"][aria-label="أرز"]')!;
    expect(rice.textContent).toContain('الباقي 5 كجم');
    type(control('المستلم', rice), '3');
    await settle();
    button('استلام')!.click();
    const sent = http.expectOne(RECEIPT);
    expect(sent.request.body).toEqual({
      lines: [
        { purchaseOrderLineId: 'l1', qty: 3, rate: 30, updatePrice: false },
        { purchaseOrderLineId: 'l2', qty: 2, rate: 80, updatePrice: false },
      ],
      notes: null,
    });
    sent.flush({ documentId: 'd1', number: 'PR_000009', lines: [] });
    await settle();
    expect(windows()).toHaveLength(1);
    expect(changed).toHaveBeenCalledTimes(1);
    // Until the order is read again the same quantities could go twice.
    expect(button('استلام')!.disabled).toBe(true);

    http.expectOne(ORDER_URL).flush(order({ status: 'PartiallyReceived', lines: [{ ...lines[0], receivedQuantity: 3 }, { ...lines[1], receivedQuantity: 2 }] }));
    await settle();
    expect(windows()[0].querySelector('[role="group"][aria-label="زيت"]')).toBeNull();
    expect(control('المستلم', windows()[0].querySelector('[role="group"][aria-label="أرز"]')!).value).toBe('2');
    expect(button('استلام')!.disabled).toBe(false);
  });

  it('sends nothing above what was ordered, and shows the server\'s own refusal with what was typed', async () => {
    const { http, settle } = await kitchen([RECEIVE], { status: 'InProgress', lines: [orderLine({ estimatedUnitCost: 30 })] });
    const quantity = control('المستلم', windows()[0]);
    type(quantity, '6');
    button('استلام')!.click();
    await settle();
    http.expectNone(RECEIPT);
    expect(alert()).toContain('أكبر من الباقي في الأمر');

    type(quantity, '4');
    await settle();
    button('استلام')!.click();
    http.expectOne(RECEIPT).flush(...refusal('المخزن مقفل للجرد.'));
    await settle();
    expect(alert()).toBe('المخزن مقفل للجرد.');
    expect(quantity.value).toBe('4');
  });

  it('shows no rows to who may not receive, and to nobody for a store outside the kitchen', async () => {
    await kitchen([MANAGE], { status: 'InProgress' });
    expect(windows()[0].querySelector('ams-receive-rows')).toBeNull();
    TestBed.resetTestingModule();
    await kitchen([MANAGE, RECEIVE], { status: 'InProgress', toKitchen: false, source: 'KitchenLine', kitchenRaised: true });
    expect(windows()[0].querySelector('ams-receive-rows')).toBeNull();
    expect(foot()).toEqual(['طباعة التقرير']);
  });

  it.each([
    ['InProgress', 'إلغاء الأمر', 'cancel', 'إلغاء أمر الشراء'],
    ['PartiallyReceived', 'إغلاق بما استُلم', 'close-short', 'إغلاق بما استُلم'],
  ])('%s: «%s» asks for a reason in a side window on top', async (status, label, route, title) => {
    const { http, settle } = await kitchen([MANAGE], { status });
    button(label)!.click();
    await settle();
    expect(windows()).toHaveLength(2);
    expect(windows()[1].querySelector('h2')!.textContent).toBe(title);
    expect(document.querySelector('.ams-reason-dialog')).toBeNull();
    const confirm = windows()[1].querySelector<HTMLButtonElement>('.ams-side-window__foot button')!;
    confirm.click();
    await settle();
    expect(windows()[1].textContent).toContain('هذا الحقل مطلوب.');
    http.expectNone(`${ORDER_URL}/${route}`);
    type(windows()[1].querySelector('textarea')!, 'تأخر المورد');
    confirm.click();
    await settle();
    expect(http.expectOne(`${ORDER_URL}/${route}`).request.body).toEqual({ reason: 'تأخر المورد' });
  });

  it('a refused step is said beside the buttons', async () => {
    const { http, settle } = await kitchen([MANAGE]);
    button('بدء التنفيذ')!.click();
    http.expectOne(`${ORDER_URL}/send`).flush(...refusal('أضف صنفًا قبل البدء.'));
    await settle();
    expect(windows()[0].querySelector('.ams-drawer__foot [role="alert"]')!.textContent!.trim()).toBe('أضف صنفًا قبل البدء.');
  });

  it.each([
    ['raised by the kitchen, for a main warehouse', { source: 'KitchenLine', kitchenRaised: true, toKitchen: false }, true],
    ['written by hand, for the kitchen', { source: 'Manual', kitchenRaised: false, toKitchen: true }, true],
    ['written by hand, for a main warehouse', { source: 'Manual', kitchenRaised: false, toKitchen: false }, false],
  ])('who manages the inventory\'s orders starts here only an order of the kitchen: %s', async (_, over, starts) => {
    await kitchen(['Inventory.PurchaseOrders.Manage'], over);
    expect(!!button('بدء التنفيذ')).toBe(starts);
  });

  it('the total of a receipt is «—» while an item that arrived has no price', async () => {
    const lines = [orderLine({ estimatedUnitCost: 30 }), orderLine({ id: 'l2', productNameAr: 'زيت', quantity: 2 })];
    const { settle } = await kitchen([RECEIVE], { status: 'InProgress', lines });
    const total = () => windows()[0].querySelector('.ams-receive__total strong')!.textContent!.trim();
    expect(total()).toBe('—');
    type(control('المستلم', windows()[0].querySelector('[role="group"][aria-label="زيت"]')!), '0');
    await settle();
    expect(total()).toContain('150');
  });

  describe('an answer that comes after another order was opened', () => {
    const OTHER = '0193a000-0000-7000-8000-000000000043';
    /** Another order takes the window while the call runs. */
    async function moveOn({ fixture, http, settle }: Awaited<ReturnType<typeof kitchen>>, over: Record<string, unknown> = {}): Promise<void> {
      fixture.componentRef.setInput('poId', OTHER);
      await settle();
      http.expectOne(`/api/inventory/purchase-orders/${OTHER}`).flush(order({ id: OTHER, number: 'PO_000043', ...over }));
      await settle();
    }

    it('a refused start is not said on it, and it can be started meanwhile', async () => {
      const shown = await kitchen([MANAGE]);
      button('بدء التنفيذ')!.click();
      const late = shown.http.expectOne(`${ORDER_URL}/send`);
      await moveOn(shown);
      expect(button('بدء التنفيذ')!.disabled).toBe(false);
      late.flush(...refusal('أضف صنفًا قبل البدء.'));
      await shown.settle();
      expect(alert()).toBeUndefined();
    });

    it('a receipt that was made leaves what is typed on it', async () => {
      const lines = [orderLine({ estimatedUnitCost: 30 })];
      const shown = await kitchen([RECEIVE], { status: 'InProgress', lines });
      const changed = vi.fn();
      shown.fixture.componentInstance.changed.subscribe(changed);
      button('استلام')!.click();
      const late = shown.http.expectOne(RECEIPT);
      await moveOn(shown, { status: 'InProgress', lines });
      type(control('المستلم', windows()[0]), '4');
      await shown.settle();
      late.flush({ documentId: 'd1', number: 'PR_000009', lines: [] });
      await shown.settle();
      expect(control('المستلم', windows()[0]).value).toBe('4');
      expect(changed).toHaveBeenCalledTimes(1);
    });

    it('a cancel that was being written goes with its own order', async () => {
      const shown = await kitchen([MANAGE], { status: 'InProgress' });
      button('إلغاء الأمر')!.click();
      await shown.settle();
      expect(windows()).toHaveLength(2);
      await moveOn(shown, { status: 'InProgress' });
      expect(windows()).toHaveLength(1);
      button('إلغاء الأمر')!.click();
      await shown.settle();
      type(windows()[1].querySelector('textarea')!, 'تأخر المورد');
      windows()[1].querySelector<HTMLButtonElement>('.ams-side-window__foot button')!.click();
      await shown.settle();
      shown.http.expectOne(`/api/inventory/purchase-orders/${OTHER}/cancel`);
      shown.http.expectNone(`${ORDER_URL}/cancel`);
    });
  });

  it('says what the page behind it has to say about the order', async () => {
    const { fixture, settle } = await kitchen([MANAGE]);
    fixture.componentRef.setInput('notice', 'أُنشئ الأمر مسودة ولم يُضف إليه: زيت.');
    await settle();
    expect(windows()[0].textContent).toContain('ولم يُضف إليه: زيت.');
  });
});
