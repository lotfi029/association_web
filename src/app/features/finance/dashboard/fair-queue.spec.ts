import { describe, expect, it } from 'vitest';
import { fairQueue } from './finance-dashboard-page';

const n = (p: string, k: number) => Array.from({ length: k }, (_, i) => `${p}${i + 1}`);

describe('fairQueue («قائمة عملك»)', () => {
  it('keeps one account row and the loans row when documents would fill the queue', () => {
    expect(fairQueue(n('d', 5), n('a', 3), ['l'], 6)).toEqual(['d1', 'd2', 'd3', 'd4', 'a1', 'l']);
  });

  it('gives the rows documents leave to more accounts', () => {
    expect(fairQueue(n('d', 2), n('a', 5), ['l'], 6)).toEqual(['d1', 'd2', 'a1', 'a2', 'a3', 'l']);
  });

  it('fills with documents when nothing else waits', () => {
    expect(fairQueue(n('d', 8), [], [], 6)).toEqual(n('d', 6));
  });

  it('shows an empty queue as empty', () => {
    expect(fairQueue([], [], [], 6)).toEqual([]);
  });
});
