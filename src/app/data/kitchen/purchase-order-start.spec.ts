import { describe, expect, it } from 'vitest';
import { mayStartKitchenOrder } from './purchase-order-start';

const SUBMIT = 'Kitchen.MaterialRequests.Submit';
const MANAGE = 'Kitchen.Purchases.Manage';
const may = (held: string, over: object) =>
  mayStartKitchenOrder({ status: 'Draft', lineCount: 2, toKitchen: true, source: 'KitchenLine', ...over }, (p) => p === held);

describe('mayStartKitchenOrder', () => {
  it('a cook starts only an order the kitchen raised, wherever it is delivered', () => {
    expect(may(SUBMIT, {})).toBe(true);
    expect(may(SUBMIT, { toKitchen: false })).toBe(true);
    expect(may(SUBMIT, { source: 'Manual' })).toBe(false);
  });

  it('who manages the kitchen\'s orders starts any that is delivered to the kitchen', () => {
    expect(may(MANAGE, { source: 'Manual' })).toBe(true);
    expect(may(MANAGE, { toKitchen: false })).toBe(false);
  });

  it('only a draft with something on it starts, and never for a reader', () => {
    expect(may(MANAGE, { status: 'InProgress' })).toBe(false);
    expect(may(MANAGE, { lineCount: 0 })).toBe(false);
    expect(may('Kitchen.Purchases.Receive', {})).toBe(false);
  });
});
