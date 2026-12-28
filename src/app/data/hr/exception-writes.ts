import { effect, Injectable, signal, untracked } from '@angular/core';

/** Every exception saved or cancelled in the app, so that whatever shows exceptions elsewhere on the page reads them again. */
@Injectable({ providedIn: 'root' })
export class ExceptionWrites {
  private readonly count = signal(0);

  made(): void {
    this.count.update((n) => n + 1);
  }

  /** Runs `then` after each one made from now on. In an injection context. */
  onEach(then: () => void): void {
    const before = this.count();
    effect(() => {
      if (this.count() !== before) untracked(then);
    });
  }
}
