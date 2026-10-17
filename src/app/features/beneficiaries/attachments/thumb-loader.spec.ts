import { describe, expect, it } from 'vitest';
import { ATTACHMENT_LIMIT } from '@data/beneficiaries/models/beneficiary.model';
import { BlobUrlCache, FetchQueue, fileKind, fileSize } from './thumb-loader';

function counting(max: number) {
  const created: string[] = [];
  const revoked: string[] = [];
  const evicted: string[] = [];
  let n = 0;
  const cache = new BlobUrlCache(max, (id) => evicted.push(id), () => {
    const url = `blob:${++n}`;
    created.push(url);
    return url;
  }, (u) => revoked.push(u));
  return { cache, created, revoked, evicted };
}

/** BS-W3 (W-R3): thumbnails — every object URL revoked once; ≤ 4 fetches in flight. */
describe('BlobUrlCache (BS-W3)', () => {
  it('evicts the least recently used beyond max and revokes it', () => {
    const { cache, revoked, evicted } = counting(2);
    cache.put('a', new Blob());
    cache.put('b', new Blob());
    cache.get('a');
    cache.put('c', new Blob());
    expect(evicted).toEqual(['b']);
    expect(revoked).toEqual(['blob:2']);
    expect(cache.has('a') && cache.has('c') && !cache.has('b')).toBe(true);
  });

  it('retain() revokes the rows a reload dropped; clear() revokes the rest; create count = revoke count', () => {
    const { cache, created, revoked } = counting(10);
    for (const id of ['a', 'b', 'c']) cache.put(id, new Blob());
    cache.put('a', new Blob()); // a replaced blob revokes the old URL
    cache.retain(['a', 'c']);
    expect(revoked).toEqual(['blob:1', 'blob:2']);
    cache.clear();
    expect(cache.size).toBe(0);
    expect(revoked.length).toBe(created.length);
    expect(new Set(revoked).size).toBe(revoked.length);
  });
});

describe('BlobUrlCache sized ATTACHMENT_LIMIT (BS-W7 C-1)', () => {
  it('holds a full beneficiary (50 thumbnails) with no eviction; clear() revokes every URL it created', () => {
    const { cache, created, revoked, evicted } = counting(ATTACHMENT_LIMIT);
    for (let i = 0; i < ATTACHMENT_LIMIT; i++) cache.put(`img-${i}`, new Blob());
    expect(created.length).toBe(50);
    expect(evicted).toEqual([]);
    expect(revoked).toEqual([]);
    cache.clear();
    expect(revoked.length).toBe(created.length);
  });
});

describe('FetchQueue (BS-W3)', () => {
  it('runs at most `limit` tasks at once, the rest in order', async () => {
    const queue = new FetchQueue(4);
    let active = 0;
    let peak = 0;
    const order: number[] = [];
    const release: (() => void)[] = [];
    const tasks = Array.from({ length: 12 }, (_, i) =>
      queue.run(
        () =>
          new Promise<void>((resolve) => {
            active++;
            peak = Math.max(peak, active);
            order.push(i);
            release.push(() => {
              active--;
              resolve();
            });
          }),
      ),
    );
    expect(queue.inFlight).toBe(4);
    expect(queue.queued).toBe(8);
    while (release.length) {
      release.shift()!();
      await new Promise((r) => setTimeout(r, 0));
    }
    await Promise.all(tasks);
    expect(peak).toBe(4);
    expect(order).toEqual([...Array(12).keys()]);
  });

  it('a stopped queue never starts the waiting tasks', async () => {
    const queue = new FetchQueue(1);
    let started = 0;
    const first = queue.run(() => new Promise<void>(() => started++));
    const second = queue.run(async () => {
      started++;
    });
    queue.stop();
    await expect(second).rejects.toThrow('stopped');
    expect(started).toBe(1);
    void first;
  });
});

describe('fileKind / fileSize (BS-W3)', () => {
  it.each([
    ['تقرير.pdf', 'pdf'],
    ['a.DOCX', 'word'],
    ['b.doc', 'word'],
    ['c.xlsx', 'excel'],
    ['d.xls', 'excel'],
    ['e.webp', 'other'],
  ] as const)('%s → %s', (name, kind) => expect(fileKind(name)).toBe(kind));

  it('Latin digits, Arabic units', () => {
    expect(fileSize(820)).toBe('820 بايت');
    expect(fileSize(12_700)).toBe('12.4 ك.ب');
    expect(fileSize(3_250_000)).toBe('3.1 م.ب');
  });
});
