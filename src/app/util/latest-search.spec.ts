import { describe, expect, it } from 'vitest';
import { latestSearch, SEARCH_FAILED } from './latest-search';

/** A search whose answers come when the spec says so. */
function searching() {
  const asked: Record<string, { answer(rows: readonly string[]): void; fail(): void }> = {};
  const search = latestSearch<string>((text) => new Promise((resolve, reject) => (asked[text] = { answer: resolve, fail: () => reject(new Error('x')) })));
  const settle = () => new Promise((r) => setTimeout(r));
  return { asked, search, settle };
}

describe('latestSearch: the answers of the last thing typed', () => {
  it('a slow answer for an earlier word does not replace the later one', async () => {
    const { asked, search, settle } = searching();
    void search.search('أر');
    void search.search('أرز');
    asked['أرز'].answer(['أرز']);
    await settle();
    expect([search.found(), search.searching()]).toEqual([['أرز'], false]);
    asked['أر'].answer(['أرنب']);
    await settle();
    expect(search.found()).toEqual(['أرز']);
  });

  it('an answer after the list was cleared does not fill it again', async () => {
    const { asked, search, settle } = searching();
    void search.search('أرز');
    expect(search.searching()).toBe(true);
    search.clear();
    expect(search.searching()).toBe(false);
    asked['أرز'].answer(['أرز']);
    await settle();
    expect(search.found()).toEqual([]);
  });

  it('a failure is said in words, and goes with the next search; a late one is not said', async () => {
    const { asked, search, settle } = searching();
    void search.search('أرز');
    asked['أرز'].fail();
    await settle();
    expect([search.failure(), search.found(), search.searching()]).toEqual([SEARCH_FAILED, [], false]);
    void search.search('زيت');
    expect(search.failure()).toBeNull();
    void search.search('زيتون');
    asked['زيت'].fail();
    asked['زيتون'].answer(['زيتون']);
    await settle();
    expect([search.failure(), search.found()]).toEqual([null, ['زيتون']]);
  });
});
