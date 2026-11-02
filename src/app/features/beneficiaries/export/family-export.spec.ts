import { describe, expect, it } from 'vitest';
import { EXPORT_SECTIONS, sectionsParam } from './family-export';

describe('FC W4: export sections', () => {
  const all = EXPORT_SECTIONS.map(([n]) => n);
  const noHealth = all.filter((n) => n !== 5);

  it('sends nothing when every visible section is chosen', () => {
    expect(sectionsParam(all, all)).toBeNull();
    expect(sectionsParam(noHealth, noHealth)).toBeNull();
  });

  it('sends the chosen sections in order, never one the caller can not see', () => {
    expect(sectionsParam([7, 1, 3], all)).toBe('1,3,7');
    expect(sectionsParam([5, 4], noHealth)).toBe('4');
  });

  it('has the API ten sections', () => {
    expect(all).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
});
