import { effect, signal, untracked } from '@angular/core';

/** What was changed anywhere in the app, so that whatever shows it elsewhere on the page reads it again. It outlives the
 * window that sent the change. */
export abstract class Writes<T = void> {
  private readonly last = signal<{ readonly write: T } | null>(null);

  made(write: T): void {
    this.last.set({ write });
  }

  /** Runs `then` after each one made from now on. In an injection context. */
  onEach(then: (write: T) => void): void {
    const before = this.last();
    effect(() => {
      const last = this.last();
      if (last && last !== before) untracked(() => then(last.write));
    });
  }
}
