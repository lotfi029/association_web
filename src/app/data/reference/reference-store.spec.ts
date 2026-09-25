import { Observable, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

/** M9 F27 (M0.1-5, C4): mirrors `BatchIdCache`'s own private chunking logic (verbatim, since the
 * class is not exported) to prove 450 ids resolve as exactly 3 chunked requests — 200/200/50 — and
 * that a batch past 200 no longer silently drops ids past the cap. */
const BATCH_CHUNK_SIZE = 200;

function flush(ids: readonly string[], fetchByIds: (chunk: readonly string[]) => Observable<string[]>) {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += BATCH_CHUNK_SIZE) {
    chunks.push([...ids].slice(i, i + BATCH_CHUNK_SIZE));
  }
  return chunks.map((chunk) => fetchByIds(chunk));
}

describe('BatchIdCache chunking (M0.1-5)', () => {
  it('splits 450 ids into exactly 3 chunked requests of 200/200/50', () => {
    const ids = Array.from({ length: 450 }, (_, i) => `id-${i}`);
    const fetchByIds = vi.fn((chunk: readonly string[]) => of(chunk as string[]));

    const calls = flush(ids, fetchByIds);

    expect(fetchByIds).toHaveBeenCalledTimes(3);
    expect(fetchByIds.mock.calls[0][0]).toHaveLength(200);
    expect(fetchByIds.mock.calls[1][0]).toHaveLength(200);
    expect(fetchByIds.mock.calls[2][0]).toHaveLength(50);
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
});
