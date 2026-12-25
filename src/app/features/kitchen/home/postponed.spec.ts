import { describe, expect, it } from 'vitest';
import { isPostponed, postpone, postponedFrom } from './postponed';

const TODAY = '2026-12-25';

describe('a decision postponed to tomorrow', () => {
  it('is hidden today and back tomorrow', () => {
    const kept = postpone({}, 'LineToFinish:l1', TODAY);
    expect(kept).toEqual({ 'LineToFinish:l1': '2026-12-26' });
    expect(isPostponed(kept, 'LineToFinish:l1', TODAY)).toBe(true);
    expect(isPostponed(kept, 'LineToFinish:l1', '2026-12-26')).toBe(false);
  });

  it('the turn of a month and of a year are days like any other', () => {
    expect(postpone({}, 'k', '2026-12-31')).toEqual({ k: '2027-01-01' });
    expect(postpone({}, 'k', '2028-02-28')).toEqual({ k: '2028-02-29' });
  });

  it('comes back sooner when its facts change, because its key does', () => {
    const kept = postpone({}, 'MealsExpiring:b1:20', TODAY);
    expect(isPostponed(kept, 'MealsExpiring:b1:12', TODAY)).toBe(false);
  });

  it('keeps the others still waiting and forgets the ones whose day has come', () => {
    const kept = postpone({ old: '2026-12-20', due: TODAY, other: '2026-12-26' }, 'new', TODAY);
    expect(kept).toEqual({ other: '2026-12-26', new: '2026-12-26' });
  });

  it('reads what the browser kept before, and nothing else', () => {
    expect(postponedFrom({ 'PoAwaitingSend:p1:Draft': '2026-12-26' })).toEqual({ 'PoAwaitingSend:p1:Draft': '2026-12-26' });
    for (const broken of [null, undefined, [], ['2026-12-26'], 'x', 3]) expect(postponedFrom(broken)).toEqual({});
    expect(postponedFrom({ good: '2026-12-26', number: 5, none: null, word: 'غدًا' })).toEqual({ good: '2026-12-26' });
  });

  it('a key named like an object\'s own property is not postponed by accident', () => {
    expect(isPostponed({}, 'constructor', TODAY)).toBe(false);
  });
});
