import { describe, expect, it } from 'vitest';
import { searchHitLink, type SearchHit } from './discovery-api.service';

const hit = (kind: string, id = '01a13f4e-0000-7000-8000-000000000001') => ({ id, kind }) as unknown as SearchHit;

describe('searchHitLink (KXW-3)', () => {
  it('opens a KXR_ extra in its drawer on the «المواد الإضافية» tab', () => {
    expect(searchHitLink(hit('production-extra'))).toEqual({ path: '/kitchen/production', query: { tab: 'extras', open: '01a13f4e-0000-7000-8000-000000000001' } });
  });

  it('keeps the plan link as it was', () => {
    expect(searchHitLink(hit('production-plan', 'p1'))).toEqual({ path: '/kitchen/plans/p1', query: null });
  });

  it('INV2-S8: opens a stock entry or a count on its own page', () => {
    expect(searchHitLink(hit('stock-entry', 'e1'))).toEqual({ path: '/inventory/stock-entries/e1', query: null });
    expect(searchHitLink(hit('stock-count', 'c1'))).toEqual({ path: '/inventory/stock-counts/c1', query: null });
  });
});
