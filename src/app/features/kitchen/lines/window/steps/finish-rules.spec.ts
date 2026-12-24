import { describe, expect, it } from 'vitest';
import type { RunPreviewItem } from '@data/kitchen/models/kv2.model';
import { finishProblem, needsReason, type FinishRow } from './finish-rules';

const row = (over: Partial<FinishRow> = {}, item: Partial<RunPreviewItem> = {}): FinishRow => ({
  item: { itemId: 'i1', itemNameAr: 'أرز', perServing: 0.1, planned: 5, retained: 5, shared: 3, available: 8, rate: 0, isExtra: false, ...item },
  used: 5,
  wasted: 0,
  reason: '',
  ...over,
});

describe('needsReason: the API\'s 10% rule', () => {
  it.each([
    [5, 5.5, false],
    [5, 4.5, false],
    [5, 5.501, true],
    [5, 4.499, true],
    [5, 0, true],
    // 0.33 and 0.3 are not exact in binary: a plain subtraction would ask here.
    [0.3, 0.33, false],
    [0.3, 0.27, false],
    [1.1, 1.21, false],
    [0.005, 0.006, true],
    [0, 3, false],
  ])('planned %s, used %s: %s', (planned, used, asks) => {
    expect(needsReason(planned, used)).toBe(asks);
  });
});

describe('finishProblem: only what the API refuses', () => {
  it('accepts the greatest number of servings, fewer than planned, and everything there is', () => {
    expect(finishProblem(60, 60, [row()], '')).toBeNull();
    expect(finishProblem(1, 60, [], '')).toBeNull();
    expect(finishProblem(50, 60, [row({ used: 5.4, wasted: 2.6 })], '')).toBeNull();
    expect(finishProblem(50, 60, [row({ wasted: null })], '')).toBeNull();
    // An item off the plan entirely (planned rounds to zero) is never asked about.
    expect(finishProblem(50, 60, [row({ used: 1 }, { planned: 0 })], '')).toBeNull();
  });

  it('keeps to the lengths the API stores', () => {
    expect(finishProblem(50, 60, [row({ used: 6, reason: 'س'.repeat(500) })], 'م'.repeat(1000))).toBeNull();
    expect(finishProblem(50, 60, [row({ used: 6, reason: 'س'.repeat(501) })], '')).toMatchObject({ itemId: 'i1', field: 'reason' });
    expect(finishProblem(50, 60, [row()], 'م'.repeat(1001))).toMatchObject({ itemId: null, field: 'notes' });
  });

  it('names the greatest number of servings, and the first row that is wrong', () => {
    expect(finishProblem(1300, 1250, [], '')?.text).toBe('أقصى ما يمكن إنتاجه مما هو متاح 1,250 حصة.');
    expect(finishProblem(50, 60, [row(), row({ used: 9 }, { itemId: 'i2', itemNameAr: 'زيت' })], '')).toMatchObject({ itemId: 'i2', field: 'used' });
  });
});
