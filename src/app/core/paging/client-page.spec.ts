import { describe, expect, it } from 'vitest';
import { clientPage } from './client-page';

describe('clientPage', () => {
  const rows = Array.from({ length: 45 }, (_, i) => i + 1);

  it('slices one page and reports the whole count', () => {
    expect(clientPage(rows, 1, 20)).toEqual({ rows: rows.slice(0, 20), totalCount: 45 });
    expect(clientPage(rows, 3, 20).rows).toEqual([41, 42, 43, 44, 45]);
  });

  it('clamps a page past the end to the last page, and below 1 to the first', () => {
    expect(clientPage(rows, 9, 20).rows).toEqual([41, 42, 43, 44, 45]);
    expect(clientPage(rows, 0, 20).rows[0]).toBe(1);
  });

  it('answers an empty list with no rows and a zero count', () => {
    expect(clientPage([], 4, 20)).toEqual({ rows: [], totalCount: 0 });
  });

  it('pages what the caller already filtered — a search match on page 2 of the whole list is on page 1 here', () => {
    const matches = rows.filter((n) => n % 21 === 0);
    expect(clientPage(matches, 1, 20)).toEqual({ rows: [21, 42], totalCount: 2 });
  });
});
