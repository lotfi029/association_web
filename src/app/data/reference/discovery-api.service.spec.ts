import { describe, expect, it } from 'vitest';
import { searchHitLink, type SearchHit } from './discovery-api.service';

const hit = (kind: string, id = '01a13f4e-0000-7000-8000-000000000001') => ({ id, kind }) as unknown as SearchHit;

describe('searchHitLink (KXW-3)', () => {
  it('opens a KXR_ extra in its drawer on the «المواد الإضافية» tab', () => {
    expect(searchHitLink(hit('production-extra'))).toEqual({ path: '/kitchen/production', query: { tab: 'extras', open: '01a13f4e-0000-7000-8000-000000000001' } });
  });

  it('sends an old plan hit to the production requests (KPW-1), the rest as it was', () => {
    expect(searchHitLink(hit('operational-plan', 'p1'))).toEqual({ path: '/kitchen/production', query: { tab: 'requests' } });
    expect(searchHitLink(hit('production-line', 'l1'))).toEqual({ path: '/kitchen/lines/l1', query: null });
    expect(searchHitLink(hit('production-request', 'r1'))).toEqual({ path: '/kitchen/requests/r1', query: null });
  });

  it('INV3-W1: opens an item or a stock document (any of the five types) on its own page', () => {
    expect(searchHitLink(hit('item', 'i1'))).toEqual({ path: '/inventory/items/i1', query: null });
    expect(searchHitLink(hit('stock-document', 'd1'))).toEqual({ path: '/inventory/documents/d1', query: null });
  });
});
