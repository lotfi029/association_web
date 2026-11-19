import { describe, expect, it } from 'vitest';
import { fitRowCount } from './fit-rows';

describe('fitRowCount', () => {
  it('counts whole rows between the list top and the screen bottom, less the reserve', () => {
    expect(fitRowCount(900, 400, 130, 58)).toBe(6);
    expect(fitRowCount(1200, 300, 130, 58)).toBe(13);
  });

  it('never goes below the minimum or above the maximum', () => {
    expect(fitRowCount(500, 450, 130, 58)).toBe(5);
    expect(fitRowCount(100000, 0, 0, 10)).toBe(100);
  });
});
