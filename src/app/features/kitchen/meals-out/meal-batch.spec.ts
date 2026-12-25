import { describe, expect, it } from 'vitest';
import { mealBatch, mealWaste } from './hand-out.fixture';
import { bySoonest, canBeHandedOut, wasteSource } from './meal-batch';

describe('meal batches and their waste: the rules', () => {
  it('only servings in date can be handed out', () => {
    expect(canBeHandedOut(mealBatch())).toBe(true);
    expect(canBeHandedOut(mealBatch({ status: 'Expired' }))).toBe(false);
    expect(canBeHandedOut(mealBatch({ status: 'Depleted', remaining: 0 }))).toBe(false);
  });

  it('what expires soonest comes first, and what cannot be handed out comes last, the newest first', () => {
    const batch = (id: string, status: string, day: string) => mealBatch({ id, status, useByUtc: `2026-12-${day}T08:00:00Z` });
    const all = [batch('old', 'Expired', '10'), batch('late', 'Available', '30'), batch('gone', 'Depleted', '20'), batch('soon', 'Available', '26')];
    expect(all.sort(bySoonest).map((b) => b.id)).toEqual(['soon', 'late', 'gone', 'old']);
  });

  it.each([
    ['a person', { employeeId: 'e1', reason: 'Expired' }, 'manual'],
    ['the expiry job', { employeeId: null, reason: 'Expired' }, 'expiry'],
    ['a short delivery', { sourceDistributionId: 'd1', reason: 'Other' }, 'shortfall'],
    ['a cancelled hand-out whose servings expired', { sourceDistributionId: 'd1', reason: 'Expired' }, 'cancelled'],
  ])('waste made by %s', (_, over, source) => {
    expect(wasteSource(mealWaste(over))).toBe(source);
  });
});
