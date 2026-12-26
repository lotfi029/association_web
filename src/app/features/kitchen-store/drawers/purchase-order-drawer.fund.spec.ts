import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { ORDER_URL, button, openOrderWindow, orderLine, order as savedOrder, type OrderWindow } from './order-window.fixture';

const order = (over: Record<string, unknown> = {}) => savedOrder({ fundId: 'f1', ...over });

const MANAGE = { kitchen: 'Kitchen.Purchases.Manage', inventory: 'Inventory.PurchaseOrders.Manage' } as const;
const SEES_MONEY = 'Finance.Transactions.View';
const CHECK = `${ORDER_URL}/fund-check`;
const short = { fundId: 'f1', fundNameAr: 'المطبخ', isActive: true, amount: 1500, balance: 1200, waiting: 300, missing: 600, enough: false };
const hidden = { ...short, amount: null, balance: null, waiting: null, missing: null };
const money = {
  purchaseOrderId: 'o', estimated: 1500, remainingEstimated: 1500, unpricedLines: 0, receivedValue: 0, returnedValue: 0, fundId: 'f1', fundNameAr: 'المطبخ',
  fundBalance: 1200, fundPendingExpenses: 300, exceedsBalance: true, documents: [],
};

/** association_docs#138: the order's window says whether its fund covers what remains, once, and never stops anyone. */
describe('PurchaseOrderDrawer and its fund', () => {
  afterEach(() => TestBed.resetTestingModule());

  const notes = (): string[] => [...document.querySelectorAll('[data-testid="fund-note"]')].map((n) => n.textContent!.replace(/[\u2066-\u2069]/g, '').trim());
  const answer = async ({ http, settle }: OrderWindow, body: object): Promise<void> => {
    http.expectOne(CHECK).flush(body);
    await settle();
  };

  it.each(['kitchen', 'inventory'] as const)('%s side: without figures it says only that the fund is short, and the order can still start', async (side) => {
    const shown = await openOrderWindow({ side, held: [MANAGE[side]], order: order() });
    expect(notes()).toEqual([]);
    await answer(shown, hidden);
    expect(notes()).toEqual(['رصيد صندوق المطبخ لا يكفي الآن.']);
    expect(button('بدء التنفيذ')!.disabled).toBe(false);
  });

  it('a finance reader sees the balance once: the money section stays, with what is missing', async () => {
    const shown = await openOrderWindow({ side: 'kitchen', held: [MANAGE.kitchen, SEES_MONEY], order: order() });
    await answer(shown, short);
    expect(notes()).toEqual([]);
    shown.http.expectOne(`${ORDER_URL}/money`).flush(money);
    await shown.settle();
    expect(notes()).toEqual([]);
    const text = document.querySelector('[role="dialog"]')!.textContent!;
    expect(text.split('1,200.00')).toHaveLength(2);
    expect(document.querySelector('[data-testid="po-money-warning"]')!.textContent).toContain('ينقص الصندوق 600.00 ج.م.');
  });

  it('a finance reader of other funds has no figure in the section, so the note says it', async () => {
    const shown = await openOrderWindow({ side: 'kitchen', held: [MANAGE.kitchen, SEES_MONEY], order: order() });
    await answer(shown, { ...hidden, enough: true });
    shown.http.expectOne(`${ORDER_URL}/money`).flush({ ...money, fundBalance: null, fundPendingExpenses: null, exceedsBalance: false });
    await shown.settle();
    expect(notes()).toEqual(['رصيد صندوق المطبخ يكفي.']);
  });

  it('is asked again with the order, and so is the money', async () => {
    const shown = await openOrderWindow({ side: 'inventory', held: [MANAGE.inventory, SEES_MONEY], order: order({ lines: [orderLine(), orderLine({ id: 'l2' })] }) });
    await answer(shown, short);
    shown.http.expectOne(`${ORDER_URL}/money`).flush(money);
    await shown.settle();
    button('حذف')!.click();
    shown.http.expectOne('/api/inventory/purchase-orders/lines/l1').flush(null);
    await shown.settle();
    shown.http.expectOne(ORDER_URL).flush(order());
    await shown.settle();
    shown.http.expectOne(CHECK);
    shown.http.expectOne(`${ORDER_URL}/money`);
  });

  it('a failed read leaves the window as it was', async () => {
    const { http, settle } = await openOrderWindow({ side: 'kitchen', held: [MANAGE.kitchen], order: order() });
    http.expectOne(CHECK).error(new ProgressEvent('error'));
    await settle();
    await settle();
    expect(notes()).toEqual([]);
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(button('بدء التنفيذ')!.disabled).toBe(false);
    http.expectNone(CHECK);
  });

  it.each(['Received', 'ClosedShort', 'Cancelled'])('an order that is %s asks nothing', async (status) => {
    const { http } = await openOrderWindow({ side: 'kitchen', held: [MANAGE.kitchen], order: order({ status }) });
    http.expectNone(CHECK);
  });

  it('an order without a fund asks nothing', async () => {
    const { http } = await openOrderWindow({ side: 'kitchen', held: [MANAGE.kitchen], order: order({ fundId: null }) });
    http.expectNone(CHECK);
  });

  it('a new order that is not saved asks nothing', async () => {
    const { http } = await openOrderWindow({ side: 'inventory', held: [MANAGE.inventory], order: null, stores: [{ id: 'w1', nameAr: 'المخزن الرئيسي' }] });
    http.expectNone((r) => r.url.endsWith('/fund-check'));
  });
});
