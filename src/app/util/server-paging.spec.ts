import { HttpHeaders } from '@angular/common/http';
import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ServerPaging, TOTAL_COUNT_HEADER, totalCount } from './server-paging';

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

describe('ServerPaging (wire page)', () => {
  it('sends 0-based pages by default and 1-based with firstPage: 1 (R2W-FU2, GET /loans/collections)', () => {
    TestBed.runInInjectionContext(() => {
      const zero = new ServerPaging(() => null);
      const one = new ServerPaging(() => null, { firstPage: 1 });
      expect(zero.params()).toEqual({ page: '0', pageSize: '50' });
      expect(one.params()).toEqual({ page: '1', pageSize: '50' });
      one.changed({ page: 3, pageSize: 20 });
      expect(one.params()).toEqual({ page: '3', pageSize: '20' });
    });
  });
});
