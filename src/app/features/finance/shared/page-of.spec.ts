import { describe, expect, it } from 'vitest';
import { pageOf } from './page-of';

describe('one page of the rows (FRD review R3)', () => {
  it('pages 1-based and reports the total of all rows', () => {
    const many = Array.from({ length: 45 }, (_, i) => i);
    expect(pageOf(many, 1, 20)).toEqual({ items: many.slice(0, 20), total: 45 });
    expect(pageOf(many, 3, 20).items).toEqual([40, 41, 42, 43, 44]);
  });
});
