import { describe, expect, it } from 'vitest';
import { EXTRA_SEGMENTS, extraSegmentCount, extrasListParams } from './extras-list';

describe('extras list (KXW-3)', () => {
  it('has the three segments, «تحتاج إجراء» on the server filter (W2)', () => {
    expect(EXTRA_SEGMENTS.map((s) => s.id)).toEqual(['PendingApproval', 'needsAction', 'all']);
  });

  it('P1: only «تحتاج إجراء» carries a count; «بانتظار الاعتماد» and «الكل» never do', () => {
    expect(extraSegmentCount('needsAction', 2)).toBe(2);
    expect(extraSegmentCount('PendingApproval', 2)).toBeNull();
    expect(extraSegmentCount('all', 2)).toBeNull();
  });

  it('sends only the filters that are set, with the page', () => {
    expect(extrasListParams('needsAction', { kitchenId: '', mealId: '', from: '', to: '' }, { page: '0', pageSize: '50' })).toEqual({ status: 'needsAction', page: '0', pageSize: '50' });
    expect(extrasListParams('all', { kitchenId: 'k', mealId: 'm', from: '2026-10-01', to: '2026-10-15' }, {})).toEqual({
      status: 'all',
      kitchenId: 'k',
      mealId: 'm',
      from: '2026-10-01',
      to: '2026-10-15',
    });
  });
});
