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

  it('says what the page behind it has to say about the order', async () => {
    const { fixture, settle } = await kitchen([MANAGE]);
    fixture.componentRef.setInput('notice', 'أُنشئ الأمر مسودة ولم يُضف إليه: زيت.');
    await settle();
    expect(windows()[0].textContent).toContain('ولم يُضف إليه: زيت.');
  });
});
