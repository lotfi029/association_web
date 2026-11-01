import { HttpHeaders } from '@angular/common/http';
import { describe, expect, it } from 'vitest';
import { TOTAL_COUNT_HEADER, totalCount } from './server-paging';

describe('totalCount (API RV6 X-Total-Count)', () => {
  it('reads the whole filtered total from the header', () => {
    expect(totalCount(new HttpHeaders({ [TOTAL_COUNT_HEADER]: '137' }), 50)).toBe(137);
  });

  it('reads a total of zero', () => {
    expect(totalCount(new HttpHeaders({ [TOTAL_COUNT_HEADER]: '0' }), 0)).toBe(0);
  });

  it('falls back to the rows on hand without the header (an API before RV6 answers the whole list)', () => {
    expect(totalCount(new HttpHeaders(), 12)).toBe(12);
    expect(totalCount(undefined, 3)).toBe(3);
  });

  it('ignores a malformed header', () => {
    expect(totalCount(new HttpHeaders({ [TOTAL_COUNT_HEADER]: 'abc' }), 7)).toBe(7);
  });
});
