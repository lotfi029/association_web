import { describe, expect, it } from 'vitest';
import { costSplit } from './production-extra.model';

describe('costSplit (KXW-0, W-D5)', () => {
  it('reads a missing cost field as 0', () => {
    expect(costSplit({ recipeMaterialsCost: 120, extrasChargedCost: 30 })).toEqual({ recipe: 120, charged: 30, overhead: 0 });
    expect(costSplit({ extrasOverheadCost: 12.5 })).toEqual({ recipe: 0, charged: 0, overhead: 12.5 });
  });

  it('hides the split only when all three are missing (an order without extras)', () => {
    expect(costSplit({})).toBeNull();
    expect(costSplit(null)).toBeNull();
    expect(costSplit({ recipeMaterialsCost: null, extrasChargedCost: null, extrasOverheadCost: null })).toBeNull();
    expect(costSplit({ recipeMaterialsCost: 0 })).toEqual({ recipe: 0, charged: 0, overhead: 0 });
  });
});
