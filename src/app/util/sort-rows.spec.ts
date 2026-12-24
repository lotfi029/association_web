import { describe, expect, it } from 'vitest';
import { SortValue, sortRows } from './sort-rows';

const order = (values: readonly SortValue[], descending = false) => sortRows(values, (v) => v, descending);

describe('sortRows', () => {
  it('orders numbers as numbers', () => {
    expect(order([10, 9, -1, 100])).toEqual([-1, 9, 10, 100]);
    expect(order([10, 9, -1, 100], true)).toEqual([100, 10, 9, -1]);
  });

  it('orders text as Arabic text, with the numbers inside it as numbers', () => {
    expect(order(['زيت', 'أرز', 'بطانية', 'إبرة'])).toEqual(['إبرة', 'أرز', 'بطانية', 'زيت']);
    expect(order(['صنف 10', 'صنف 9'])).toEqual(['صنف 9', 'صنف 10']);
  });

  it('keeps a value that is not there last in both directions', () => {
    expect(order([null, 2, undefined, 1])).toEqual([1, 2, null, undefined]);
    expect(order([null, 2, undefined, 1], true)).toEqual([2, 1, null, undefined]);
    expect(order(['—', 'ب', '', 'أ'], true)).toEqual(['ب', 'أ', '—', '']);
  });

  it('keeps equal rows in the order they came, in both directions, and leaves the list it was given alone', () => {
    const rows = [{ n: 'أ', v: 1 }, { n: 'ب', v: 2 }, { n: 'ج', v: 1 }];
    expect(sortRows(rows, (r) => r.v, false).map((r) => r.n)).toEqual(['أ', 'ج', 'ب']);
    expect(sortRows(rows, (r) => r.v, true).map((r) => r.n)).toEqual(['ب', 'أ', 'ج']);
    expect(rows.map((r) => r.n)).toEqual(['أ', 'ب', 'ج']);
  });
});
