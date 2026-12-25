import { signal } from '@angular/core';
import { describe, expect, it } from 'vitest';
import { RecordCalls } from './record-calls';

describe('RecordCalls: a call belongs to the record it was made for', () => {
  function gate() {
    let open!: () => void;
    const wait = new Promise<void>((resolve) => (open = resolve));
    return { wait, open };
  }

  it('is busy only while its own record is on screen, and says whether it still is', async () => {
    const id = signal<string | null>('a');
    const calls = new RecordCalls(id);
    const { wait, open } = gate();
    const seen: boolean[] = [];
    const work = calls.run(async (here) => {
      seen.push(here());
      await wait;
      seen.push(here());
    });
    expect(calls.busy()).toBe(true);
    id.set('b');
    expect(calls.busy()).toBe(false);
    open();
    await work;
    expect(seen).toEqual([true, false]);
  });

  it('back on the record, the call that still runs keeps it busy until it ends', async () => {
    const id = signal<string | null>('a');
    const calls = new RecordCalls(id);
    const { wait, open } = gate();
    const work = calls.run(() => wait);
    id.set('b');
    await calls.run(async () => undefined);
    id.set('a');
    expect(calls.busy()).toBe(true);
    open();
    await work;
    expect(calls.busy()).toBe(false);
  });

  it('a failure frees the record and reaches the caller', async () => {
    const calls = new RecordCalls(signal('a'));
    await expect(calls.run(() => Promise.reject(new Error('no')))).rejects.toThrow('no');
    expect(calls.busy()).toBe(false);
  });
});