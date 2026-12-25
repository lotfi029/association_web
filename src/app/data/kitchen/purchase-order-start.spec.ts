import { describe, expect, it } from 'vitest';
import { mayStartOrder } from './purchase-order-start';

const SUBMIT = 'Kitchen.MaterialRequests.Submit';
const MANAGE = 'Kitchen.Purchases.Manage';
const INVENTORY = 'Inventory.PurchaseOrders.Manage';
const may = (held: string, over: object, operates: readonly string[] = ['w1']) =>
  mayStartOrder({ status: 'Draft', lineCount: 2, toKitchen: true, source: 'KitchenLine', warehouseId: 'w1', ...over }, (p) => p === held, (id) => operates.includes(id));

describe('mayStartOrder', () => {
  it('a cook starts only an order the kitchen raised, wherever it is delivered', () => {
    expect(may(SUBMIT, {})).toBe(true);
    expect(may(SUBMIT, { toKitchen: false })).toBe(true);
    expect(may(SUBMIT, { source: 'Manual' })).toBe(false);
  });

  it('who manages the kitchen\'s orders starts any that is delivered to the kitchen', () => {
    expect(may(MANAGE, { source: 'Manual' })).toBe(true);
    expect(may(MANAGE, { toKitchen: false })).toBe(false);
  });

  it('who manages the inventory\'s orders starts any that is delivered to a warehouse of theirs', () => {
    expect(may(INVENTORY, { source: 'Manual', toKitchen: false })).toBe(true);
    expect(may(INVENTORY, { source: 'Manual' })).toBe(true);
    expect(may(INVENTORY, {}, ['w2'])).toBe(false);
  });

  it('an order read by itself says who raised it, and has no count of its lines', () => {
    expect(may(SUBMIT, { lineCount: undefined, kitchenRaised: false })).toBe(false);
    expect(may(SUBMIT, { lineCount: undefined, kitchenRaised: true, source: 'Manual' })).toBe(true);
  });

  it('only a draft with something on it starts, and never for a reader', () => {
    expect(may(MANAGE, { status: 'InProgress' })).toBe(false);
    expect(may(MANAGE, { lineCount: 0 })).toBe(false);
    expect(may('Kitchen.Purchases.Receive', {})).toBe(false);
  });
});
