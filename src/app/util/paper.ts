import { ApplicationRef, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { onIphoneOrIpad } from './apple-device';

/**
 * Whether the page is on its way to paper, for a part that is drawn another way there (a table is no cards, a list has no buttons).
 * The browser takes the paper as soon as `beforeprint` is over and waits for no redraw, not even one in a microtask. So everything
 * that reads `on` is drawn again before the event ends, whoever prints (a button, or Ctrl+P). `print()` is therefore
 * called outside a redraw: one cannot run inside another. A look that is only switched to print (a proof, the browser's own tools)
 * sends no such event; the change of the media says it.
 */
@Injectable({ providedIn: 'root' })
export class Paper {
  private readonly printing = signal(false);
  readonly on = this.printing.asReadonly();

  /** Every print button calls it. An iPhone or an iPad may do nothing for `window.print()`: there `asFile` has the server make a PDF, which the
   * share sheet prints (association_docs#260). Every other device opens its print window, at once or when `here` has the page ready for it. */
  print(asFile: () => void, here: (print: () => void) => void = (print) => print()): void {
    if (onIphoneOrIpad()) asFile();
    else here(() => window.print());
  }

  constructor() {
    const app = inject(ApplicationRef);
    const before = (): void => {
      this.printing.set(true);
      app.tick();
    };
    const after = (): void => this.printing.set(false);
    const changed = (event: MediaQueryListEvent): void => this.printing.set(event.matches);
    const media = typeof window.matchMedia === 'function' ? window.matchMedia('print') : null;
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    media?.addEventListener('change', changed);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
      media?.removeEventListener('change', changed);
    });
  }
}
