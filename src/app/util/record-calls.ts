import { computed, signal, untracked } from '@angular/core';

/**
 * The calls of a window that may be closed, or moved to another record, while one runs. A call belongs to the record it was made for:
 * only that record is `busy` meanwhile, and `here()` says after each `await` whether it is still the one on screen. When it is not,
 * nothing of the answer may be written on screen: no refusal, no cleared typing, no closed form. A list and a toast may follow it.
 */
export class RecordCalls {
  private readonly running = signal<readonly (string | null)[]>([]);

  constructor(private readonly id: () => string | null) {}

  /** The record on screen has a call on its way. */
  readonly busy = computed(() => this.running().includes(this.id()));

  /** `here` of the record on screen now. */
  watch(): () => boolean {
    const id = untracked(this.id);
    return () => untracked(this.id) === id;
  }

  async run<T>(work: (here: () => boolean) => Promise<T>): Promise<T> {
    const id = untracked(this.id);
    this.running.update((all) => [...all, id]);
    try {
      return await work(this.watch());
    } finally {
      this.running.update((all) => all.filter((_, i) => i !== all.indexOf(id)));
    }
  }
}
