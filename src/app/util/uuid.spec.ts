import { afterEach, describe, expect, it, vi } from 'vitest';
import { newUuid } from './uuid';

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('newUuid', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is a hyphenated UUID, another one each time', () => {
    const made = Array.from({ length: 50 }, newUuid);
    for (const id of made) expect(id).toMatch(V4);
    expect(new Set(made).size).toBe(50);
  });

  it('on a plain http address, where `randomUUID` is not there, it is one too', () => {
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array<ArrayBuffer>) => real.getRandomValues(bytes) });
    const made = Array.from({ length: 50 }, newUuid);
    for (const id of made) expect(id).toMatch(V4);
    expect(new Set(made).size).toBe(50);
  });
});
