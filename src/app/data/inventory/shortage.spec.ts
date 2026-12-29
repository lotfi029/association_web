import { describe, expect, it } from 'vitest';
import { firstToBuy, quantityToBuy } from './shortage';

const at = (warehouseId: string, qty: number, minQty: number, onOrder: number) => ({ warehouseId, qty, minQty, onOrder });

describe('quantityToBuy: «حد الطلب» less the balance less what is on order', () => {
  it.each([
    ['nothing on order', at('w', 5, 12, 0), 7],
    ['a part of it on order', at('w', 5, 12, 3), 4],
    ['on order covers it exactly', at('w', 5, 12, 7), null],
    ['on order is more than it', at('w', 5, 12, 20), null],
    ['a balance below zero', at('w', -2, 4, 0), 6],
    ['fractions, with no rounding noise', at('w', 0.1, 0.3, 0), 0.2],
  ])('%s', (_, row, quantity) => {
    expect(quantityToBuy(row, true)).toBe(quantity);
  });

  it('a unit that takes no fractions is bought whole, enough to reach the level', () => {
    expect(quantityToBuy(at('w', 0, 2.5, 0), false)).toBe(3);
    expect(quantityToBuy(at('w', 1, 4, 0), false)).toBe(3);
  });
});

describe('firstToBuy: where «شراء» starts for an item under its level in more than one warehouse', () => {
  it('is the first warehouse with nothing on order', () => {
    expect(firstToBuy([at('w1', 0, 9, 9), at('w2', 0, 5, 2), at('w3', 0, 4, 0), at('w4', 0, 1, 0)])?.warehouseId).toBe('w3');
  });

  it('is the first one that still lacks something when each has something on order, else simply the first', () => {
    expect(firstToBuy([at('w1', 0, 9, 9), at('w2', 0, 5, 2)])?.warehouseId).toBe('w2');
    expect(firstToBuy([at('w1', 0, 9, 9), at('w2', 0, 5, 5)])?.warehouseId).toBe('w1');
    expect(firstToBuy([])).toBeUndefined();
  });
});
