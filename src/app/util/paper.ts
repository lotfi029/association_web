import { ApplicationRef, DestroyRef, inject, Injectable, InjectionToken, signal } from '@angular/core';
import { inHomeScreenApp } from './apple-device';

/** Whether the app on the home screen of an iPhone can print (association_docs#312). Not known until it is tried on a real one: with
 * `false` here every print button of that app says to open Safari instead (association_docs#313). */
export const PRINTS_FROM_HOME_SCREEN = new InjectionToken<boolean>('PRINTS_FROM_HOME_SCREEN', { providedIn: 'root', factory: () => true });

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

  private readonly refused = signal(false);
  /** «طباعة» was pressed where nothing can be printed: the app root says where it can (`app.ts`), and takes it back with `said`. */
  readonly elsewhere = this.refused.asReadonly();
  private readonly prints = inject(PRINTS_FROM_HOME_SCREEN);

  /** False: nothing can be printed here, and the person is told. */
  mayPrint(): boolean {
    if (this.prints || !inHomeScreenApp()) return true;
    this.refused.set(true);
    return false;
  }
  /** Every print button calls it: opens the browser's print window. */
  print(): void {
    if (this.mayPrint()) window.print();
  }
  said(): void {
    this.refused.set(false);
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
