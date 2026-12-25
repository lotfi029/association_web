import { describe, expect, it } from 'vitest';
import type { LineMovementItem, MaterialRequestSummary } from '@data/kitchen/models/kv2.model';
import { heldNow, lineNow, lineOrders, lineStatus, type LineNowFacts } from './line-now';

const facts = (over: Partial<LineNowFacts>): LineNowFacts => ({ status: 'AwaitingMaterials', orders: [], leftovers: false, mealsLeft: 0, ...over });
const draft = { id: 'po1', number: 'PO_1', state: 'draft' } as const;
const open = { id: 'po2', number: 'PO_2', state: 'open' } as const;
const pending = { id: 'po3', number: null, state: 'pending' } as const;

describe('lineNow: what a line waits for, and its one main button', () => {
  it.each([
    ['a draft', facts({ status: 'Draft' }), 'activate', 'تفعيل'],
    ['short, nothing ordered', facts({}), 'buy', 'شراء المواد'],
    ['its order is a draft', facts({ orders: [draft] }), 'start-order', 'بدء التنفيذ'],
    ['its order is on the way', facts({ orders: [open] }), 'receive', 'استلام'],
    ['ready', facts({ status: 'Ready' }), 'start', 'بدء الإنتاج'],
    ['in production', facts({ status: 'InProduction' }), 'finish', 'إنهاء الإنتاج'],
    ['produced, materials left', facts({ status: 'Produced', leftovers: true, mealsLeft: 5 }), 'return', 'إرجاع للمخزن'],
    ['produced, meals remain', facts({ status: 'Produced', mealsLeft: 5 }), 'done', 'صرف'],
    ['produced, nothing remains', facts({ status: 'Produced' }), 'done', null],
    ['cancelled', facts({ status: 'Cancelled', leftovers: true, mealsLeft: 5 }), 'cancelled', null],
  ])('%s', (_, input, step, label) => {
    const now = lineNow(input);
    expect([now.step, now.action?.label ?? null]).toEqual([step, label]);
  });

  it('an order on the way comes before a draft one, and names the order its button acts on', () => {
    const now = lineNow(facts({ orders: [draft, open] }));
    expect([now.step, now.order?.id]).toEqual(['receive', 'po2']);
    expect(lineNow(facts({ orders: [pending, draft] })).order?.id).toBe('po1');
  });

  it('an order the store has not made yet has no button', () => {
    expect(lineNow(facts({ orders: [pending] }))).toMatchObject({ step: 'ordering', action: null });
  });

  it('an order still open does not hold back a line that is already ready', () => {
    expect(lineNow(facts({ status: 'Ready', orders: [open] })).step).toBe('start');
  });

  it('every button carries the permissions of its call', () => {
    const anyOf = (over: Partial<LineNowFacts>) => lineNow(facts(over)).action?.anyOf;
    expect(anyOf({ status: 'Draft' })).toEqual(['Kitchen.Production.Create']);
    expect(anyOf({})).toEqual(['Kitchen.MaterialRequests.Submit']);
    expect(anyOf({ orders: [draft] })).toEqual(['Kitchen.MaterialRequests.Submit', 'Inventory.PurchaseOrders.Manage', 'Kitchen.Purchases.Manage']);
    expect(anyOf({ orders: [open] })).toEqual(['Kitchen.Purchases.Receive']);
    for (const f of [{ status: 'Ready' }, { status: 'InProduction' }, { status: 'Produced', leftovers: true }]) expect(anyOf(f)).toEqual(['Kitchen.Production.Produce']);
    expect(anyOf({ status: 'Produced', mealsLeft: 1 })).toEqual(['Kitchen.MealDistributions.Create']);
  });
});

describe('lineStatus: five statuses plus «ملغى»', () => {
  it('shows every stored status as one of the six', () => {
    const stored = ['Draft', 'AwaitingMaterials', 'AwaitingPurchase', 'MaterialsRejected', 'Ready', 'InProduction', 'PartiallyProduced', 'ToClose', 'Produced', 'ClosedShort', 'Cancelled'];
    expect([...new Set(stored.map(lineStatus))]).toEqual(['Draft', 'AwaitingMaterials', 'Ready', 'InProduction', 'Produced', 'Cancelled']);
  });

  it('a stored status steps like the one it is shown as', () => {
    expect(lineNow(facts({ status: 'ToClose' })).step).toBe('finish');
    expect(lineNow(facts({ status: 'ClosedShort', leftovers: true })).step).toBe('return');
  });
});

describe('heldNow: what a line still holds of each item', () => {
  const movement = (itemId: string, kind: string, qty: number) => ({ itemId, kind, qty }) as LineMovementItem;

  it('adds what came in and takes off everything that left, to the gram', () => {
    const held = heldNow([
      movement('rice', 'Received', 5.1),
      movement('rice', 'FromShared', 0.2),
      movement('rice', 'Consumed', 4),
      movement('rice', 'Wasted', 0.3),
      movement('rice', 'Returned', 0.5),
      movement('rice', 'Released', 0.4),
      movement('oil', 'Received', 2),
      movement('oil', 'ReceiptCancelled', 2),
    ]);
    expect([...held]).toEqual([
      ['rice', 0.1],
      ['oil', 0],
    ]);
  });
});

describe('lineOrders: the purchase orders a line still waits for', () => {
  const request = (purchaseOrderId: string | null, purchaseOrderStatus: string | null) =>
    ({ purchaseOrderId, purchaseOrderStatus, purchaseOrderNumber: purchaseOrderId && `N-${purchaseOrderId}` }) as MaterialRequestSummary;

  it('keeps the live ones, each once, and leaves out the finished and the cancelled', () => {
    const orders = lineOrders([
      request('a', 'Draft'),
      request('b', 'InProgress'),
      request('b', 'InProgress'),
      request('c', 'PartiallyReceived'),
      request('d', 'Pending'),
      request('e', 'Received'),
      request('f', 'Cancelled'),
      request(null, null),
    ]);
    expect(orders.map((o) => [o.id, o.state])).toEqual([
      ['a', 'draft'],
      ['b', 'open'],
      ['c', 'open'],
      ['d', 'pending'],
    ]);
    expect(orders[0].number).toBe('N-a');
  });

  it('the one asked for first comes first: the API lists the newest first', () => {
    const at = (id: string, submittedAtUtc: string) => ({ ...request(id, 'InProgress'), submittedAtUtc });
    const orders = lineOrders([at('newest', '2026-12-25T10:00:00Z'), at('oldest', '2026-12-24T08:00:00Z'), at('middle', '2026-12-25T09:00:00Z')]);
    expect(orders.map((o) => o.id)).toEqual(['oldest', 'middle', 'newest']);
    expect(lineNow(facts({ orders })).order?.id).toBe('oldest');
  });

  it('a received order is waited for until the API has given its goods to the line', () => {
    const received = (status: string, over: Partial<MaterialRequestSummary> = {}) => lineOrders([{ ...request('a', 'Received'), status, transferDocumentId: null, ...over }]);
    expect(received('Submitted').map((o) => o.state)).toEqual(['arrived']);
    expect(received('PartiallyFulfilled').map((o) => o.state)).toEqual(['arrived']);
    expect(received('Fulfilled')).toEqual([]);
    // An old request that also waits for a transfer never closes by its order.
    expect(received('PartiallyFulfilled', { transferDocumentId: 't1' })).toEqual([]);
    expect(lineNow(facts({ orders: received('Submitted') }))).toMatchObject({ step: 'ordering', action: null });
    expect(lineNow(facts({ orders: [...received('Submitted'), draft] })).step).toBe('start-order');
  });
});
