import { describe, expect, it } from 'vitest';
import type { LineLeftover } from '@data/kitchen/models/kv2.model';
import { storeItem } from './material-out.fixture';
import { leftByItem, noneShared } from './store-left';

const line = (lineId: string, warehouseId: string | null, items: readonly (readonly [string, number])[], nameAr: string | null = `بند ${lineId}`): LineLeftover => ({
  lineId, number: `KPO_${lineId}`, nameAr, warehouseId, warehouseNameAr: null, plannedDate: '2026-12-25', closedAtUtc: null,
  items: items.map(([itemId, qty]) => ({ itemId, itemNameAr: itemId, stockUomNameAr: 'كجم', qty })),
});

describe('leftByItem', () => {
  it('adds up an item over its lines, in the order they were closed', () => {
    const left = leftByItem([line('1', 'w1', [['i1', 0.1], ['i2', 4]]), line('2', 'w1', [['i1', 0.2]], null)], 'w1');
    expect(left.get('i1')).toEqual({
      qty: 0.3,
      unit: 'كجم',
      lines: [{ lineId: '1', name: 'بند 1', number: 'KPO_1', qty: 0.1 }, { lineId: '2', name: 'KPO_2', number: 'KPO_2', qty: 0.2 }],
    });
    expect(left.get('i2')?.lines).toHaveLength(1);
  });

  it('leaves out the lines of another warehouse and of none', () => {
    const lines = [line('1', 'w2', [['i1', 1]]), line('2', null, [['i1', 1]])];
    expect(leftByItem(lines, 'w1').size).toBe(0);
    expect(leftByItem(lines, null).size).toBe(0);
  });
});

describe('noneShared', () => {
  it.each([
    ['all of it kept for lines', { qty: 7, attributed: 7, shared: 0 }, true],
    ['some shared', { qty: 7, attributed: 4, shared: 3 }, false],
    ['only on the way', { qty: 0, attributed: 0, shared: 0, inTransit: 5 }, false],
    ['kept for lines, and more on the way', { qty: 2, attributed: 2, shared: 0, inTransit: 5 }, true],
  ])('%s', (_what, over, expected) => {
    expect(noneShared(storeItem(over))).toBe(expected);
  });
});
