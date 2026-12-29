import { describe, expect, it } from 'vitest';
import { wholeRowsHeight } from './whole-rows';

const rows = (count: number, height: number, from: number) => Array.from({ length: count }, (_, i) => ({ top: from + i * height, bottom: from + (i + 1) * height }));

describe('wholeRowsHeight', () => {
  it('ends the area at the last row that stands whole in it', () => {
    expect(wholeRowsHeight(240, rows(9, 56, 44))).toBe(212);
    expect(wholeRowsHeight(240, rows(9, 56, 44.4))).toBe(213);
  });

  it('leaves the area as it is when no row crosses its end', () => {
    expect(wholeRowsHeight(212, rows(9, 56, 44))).toBeNull();
    expect(wholeRowsHeight(600, rows(3, 56, 44))).toBeNull();
  });

  it('never hides the only row there is room for a part of', () => {
    expect(wholeRowsHeight(80, rows(9, 56, 44))).toBeNull();
  });
});
