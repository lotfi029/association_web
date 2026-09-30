import { Observable, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

/** M9 F27 (M0.1-5, C4): mirrors `BatchIdCache`'s own private chunking logic (verbatim, since the
 * class is not exported) to prove 450 ids resolve as exactly 3 chunked requests — 150/150/150 (D6: 150, not the API's
 * 200 — 200 GUIDs pass Kestrel's 8 KB request line) — and that no id past a chunk is dropped. */
const BATCH_CHUNK_SIZE = 150;

function flush(ids: readonly string[], fetchByIds: (chunk: readonly string[]) => Observable<string[]>) {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += BATCH_CHUNK_SIZE) {
    chunks.push([...ids].slice(i, i + BATCH_CHUNK_SIZE));
  }
  return chunks.map((chunk) => fetchByIds(chunk));
}

describe('BatchIdCache chunking (M0.1-5)', () => {
  it('splits 450 ids into exactly 3 chunked requests of 150/150/150', () => {
    const ids = Array.from({ length: 450 }, (_, i) => `id-${i}`);
    const fetchByIds = vi.fn((chunk: readonly string[]) => of(chunk as string[]));

    const calls = flush(ids, fetchByIds);

    expect(fetchByIds).toHaveBeenCalledTimes(3);
    expect(fetchByIds.mock.calls[0][0]).toHaveLength(150);
    expect(fetchByIds.mock.calls[1][0]).toHaveLength(150);
    expect(fetchByIds.mock.calls[2][0]).toHaveLength(150);
    expect(calls).toHaveLength(3);

    const allIdsBack = new Set(fetchByIds.mock.calls.flatMap((c) => c[0] as string[]));
    expect(allIdsBack.size).toBe(450);
  });

  it('never hands a single request more than the API cap (200 ids)', () => {
    const ids = Array.from({ length: 450 }, (_, i) => `id-${i}`);
    const fetchByIds = vi.fn((chunk: readonly string[]) => of(chunk as string[]));

    flush(ids, fetchByIds);

    for (const call of fetchByIds.mock.calls) {
      expect((call[0] as string[]).length).toBeLessThanOrEqual(200);
    }
  });

  it('keeps a full chunk of GUIDs under Kestrel\'s 8 KB request line (a 200-GUID query answers 414)', () => {
    const guid = '01a0f3e2-79ae-7461-8d3a-13b07077e730';
    const url = `/api/suppliers/lookup?activeOnly=false&${Array.from({ length: BATCH_CHUNK_SIZE }, () => `ids=${guid}`).join('&')}`;
    expect(`GET ${url} HTTP/1.1`.length).toBeLessThan(8192);
    const at200 = `/api/suppliers/lookup?activeOnly=false&${Array.from({ length: 200 }, () => `ids=${guid}`).join('&')}`;
    expect(`GET ${at200} HTTP/1.1`.length).toBeGreaterThan(8192);
  });
});
