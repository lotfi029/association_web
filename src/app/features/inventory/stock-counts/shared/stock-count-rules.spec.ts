import { describe, expect, it } from 'vitest';
import { canCreateCount, countDifference, PICKABLE_COUNT_REASONS, stockCountStatusPill } from './stock-count-rules';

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
});
