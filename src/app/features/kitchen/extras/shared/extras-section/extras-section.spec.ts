import { describe, expect, it } from 'vitest';
import type { ProductionExtraSummary } from '@data/kitchen/models/production-extra.model';
import { EXTRA_STATUS_VARIANT, extrasForMeal } from './extras-section';

const row = (id: string, productionOrderId: string) => ({ id, productionOrderId }) as unknown as ProductionExtraSummary;

describe('extras section (KXW-2)', () => {
  it("narrows a plan's extras to the chosen meal", () => {
    const rows = [row('a', 'o1'), row('b', 'o2'), row('c', 'o1')];
    expect(extrasForMeal(rows, 'o1').map((r) => r.id)).toEqual(['a', 'c']);
    expect(extrasForMeal(rows, null)).toHaveLength(3);
  });

  it('gives every status a tone', () => {
    expect(Object.keys(EXTRA_STATUS_VARIANT).sort()).toEqual(['Approved', 'Cancelled', 'PendingApproval', 'Rejected']);
  });
});
