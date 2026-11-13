import { describe, expect, it } from 'vitest';
import {
  addRowBlock,
  canCreateCount,
  countDifference,
  countProblemMessage,
  PICKABLE_COUNT_REASONS,
  stockCountStatusPill,
  takesNewBatch,
} from './stock-count-rules';

const P = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';

describe('stock count rules (INV2-S8)', () => {
  it('creates with the count permission or the kitchen store side', () => {
    expect(canCreateCount((p) => p === 'Inventory.StockCounts.Create')).toBe(true);
    expect(canCreateCount((p) => p === 'Kitchen.Store.Operate')).toBe(true);
    expect(canCreateCount((p) => p === 'Inventory.StockCounts.View')).toBe(false);
  });

  it('never offers the system reasons', () => {
    expect(PICKABLE_COUNT_REASONS).not.toContain('TransitLoss');
    expect(PICKABLE_COUNT_REASONS).not.toContain('Opening');
  });

  it('computes the difference only for a counted row', () => {
    expect(countDifference(10, null)).toBeNull();
    expect(countDifference(10, 7.5)).toBe(-2.5);
    expect(countDifference(0.1, 0.3)).toBe(0.2);
  });

  it('labels the statuses in Arabic', () => {
    expect(stockCountStatusPill('Submitted').label).toBe('مُرحّل');
    expect(stockCountStatusPill('x').variant).toBe('neutral');
  });

  it('refuses a second (product, no batch) row and a lendable product on an opening count', () => {
    const rows = [
      { key: 'a', productId: P, batchId: null },
      { key: 'b', productId: 'q', batchId: B },
    ];
    expect(addRowBlock(rows, P, false)).toEqual({ reason: 'exists', key: 'a' });
    expect(addRowBlock(rows, 'q', false)).toBeNull();
    expect(addRowBlock(rows, 'z', true)).toEqual({ reason: 'lendable' });
    // UOM: the same product in another unit is a new row.
    expect(addRowBlock([{ key: 'a', productId: P, batchId: null, unitId: 'u1' }], P, false, 'u2')).toBeNull();
    expect(addRowBlock([{ key: 'a', productId: P, batchId: null, unitId: 'u1' }], P, false, 'u1')).toEqual({ reason: 'exists', key: 'a' });
  });

  it('gives a new batch number / expiry only to an opening row not known to be untracked', () => {
    expect(takesNewBatch(true, null, true)).toBe(true);
    expect(takesNewBatch(true, null, undefined)).toBe(true);
    expect(takesNewBatch(true, null, false)).toBe(false);
    expect(takesNewBatch(true, B, true)).toBe(false);
    expect(takesNewBatch(false, null, true)).toBe(false);
  });

  it('names the product and batch of a count 409, never its id', () => {
    const name = () => 'أرز';
    const batch = (_p: string, b: string | null) => (b ? 'الدفعة L-1' : 'بدون دفعة');
    const dup = countProblemMessage('StockCount.DuplicateLine', [P, B], name, batch)!;
    expect(dup.message).toContain('«أرز» (الدفعة L-1)');
    expect(dup.message).not.toContain(P);
    expect(dup.batchId).toBe(B);
    expect(countProblemMessage('StockCount.DuplicateLine', [P, '-'], name, batch)!.message).toContain('(بدون دفعة)');
    // RVF-LOW (W2): the unit id the API appends is named, and kept for matching the row
    const U = '33333333-3333-3333-3333-333333333333';
    const withUnit = countProblemMessage('StockCount.DuplicateLine', [P, '-', U], name, batch, (u) => (u === U ? 'كرتونة' : ''))!;
    expect(withUnit.message).toContain('بوحدة «كرتونة»');
    expect(withUnit.message).not.toContain(U);
    expect(withUnit.unitId).toBe(U);
    const stale = countProblemMessage('StockCount.StockChangedSinceCount', [P], name, batch)!;
    expect(stale.message).toContain('«أرز»');
    expect(stale.message).not.toContain(P);
    expect(countProblemMessage('StockCount.NotDraft', [P], name, batch)).toBeNull();
    expect(countProblemMessage('StockCount.DuplicateLine', undefined, name, batch)).toBeNull();
  });
});
