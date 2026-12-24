import { describe, expect, it } from 'vitest';
import { pageThrough } from './page-through';

const rows = (n: number) => Array.from({ length: n }, (_, i) => i);

/** CR-WEB (WEBF-2/3/7, C-4): every page, from the endpoint's own base, stopping at totalCount / a short page / 100 pages. */
describe('pageThrough', () => {
  it('reads three 0-based pages until totalCount', async () => {
    const all = rows(450);
    const asked: number[] = [];
    const result = await pageThrough((page, size) => {
      asked.push(page);
      return Promise.resolve({ items: all.slice(page * size, page * size + size), totalCount: 450 });
    }, { firstPage: 0 });
    expect(asked).toEqual([0, 1, 2]);
    expect(result.items.length).toBe(450);
    expect(result.totalCount).toBe(450);
  });

  it('starts at 1 for a 1-based endpoint', async () => {
    const asked: number[] = [];
    await pageThrough((page) => {
      asked.push(page);
      return Promise.resolve({ items: rows(page === 1 ? 200 : 10), totalCount: 210 });
    }, { firstPage: 1 });
    expect(asked).toEqual([1, 2]);
  });

  it('stops on a short page even if totalCount says more', async () => {
    let calls = 0;
    const result = await pageThrough(() => {
      calls++;
      return Promise.resolve({ items: rows(5), totalCount: 999 });
    }, { firstPage: 0 });
    expect(calls).toBe(1);
    expect(result.items.length).toBe(5);
  });

  it('never reads more than maxPages pages', async () => {
    let calls = 0;
    await pageThrough(() => {
      calls++;
      return Promise.resolve({ items: rows(2), totalCount: 1_000_000 });
    }, { firstPage: 0, pageSize: 2, maxPages: 100 });
    expect(calls).toBe(100);
  });

  it('reports each page, and stops when told to', async () => {
    const seen: string[] = [];
    const result = await pageThrough(() => Promise.resolve({ items: rows(2), totalCount: 10 }), {
      firstPage: 0,
      pageSize: 2,
      onPage: (loaded, total) => {
        seen.push(`${loaded}/${total}`);
        return loaded < 4;
      },
    });
    expect(seen).toEqual(['2/10', '4/10']);
    expect(result.items.length).toBe(4);
  });
});
