import { afterEach, describe, expect, it, vi } from 'vitest';
import { readJson, writeJson } from './safe-storage';

describe('safe-storage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('round-trips a JSON value', () => {
    writeJson('k', { a: [1, 2] });
    expect(readJson('k', null)).toEqual({ a: [1, 2] });
  });

  it('gives the fallback for a missing key or a value that is not JSON', () => {
    expect(readJson('missing', 7)).toBe(7);
    localStorage.setItem('bad', '{not json');
    expect(readJson('bad', 'x')).toBe('x');
  });

  it('never throws when storage itself throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(readJson('k', false)).toBe(false);
    expect(() => writeJson('k', true)).not.toThrow();
  });
});
