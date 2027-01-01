import { DestroyRef, ElementRef, Injectable, effect, inject, untracked } from '@angular/core';
import { Saves } from '@util/saves';

/** What a control built of buttons sends up when a person chose something in it: a native field says it with `input` and `change`. */
const CHOSEN = 'ams-chosen';
export const tellChosen = (control: ElementRef<HTMLElement>): unknown => control.nativeElement.dispatchEvent(new CustomEvent(CHOSEN, { bubbles: true }));

interface WorkWindow {
  readonly open: () => boolean;
  /** What its caller knows of it; undefined: the caller says nothing, and what the person did in the window counts. */
  readonly dirty: () => boolean | undefined;
  readonly busy?: () => boolean;
  /** A window that stays after a save: what was typed in a field that is gone since then was saved with it. */
  readonly staysAfterSave?: () => boolean;
}

/**
 * What is typed and not saved in the windows on screen (association_docs#310), and whether one of them saves. A window asks before it is
 * closed, and nothing under it can be pressed, so its page need not know of it. A press on a push comes from outside the app: the shell
 * asks here.
 */
@Injectable({ providedIn: 'root' })
export class TypedWork {
  private readonly windows = new Set<{ readonly typed: () => boolean; readonly busy: () => boolean }>();

  add(window: { readonly typed: () => boolean; readonly busy: () => boolean }): () => void {
    this.windows.add(window);
    return () => this.windows.delete(window);
  }

  any(): boolean {
    return [...this.windows].some((window) => window.typed());
  }

  saving(): boolean {
    return [...this.windows].some((window) => window.busy());
  }
}

/** Counted for the window it happened in, and not for the one that window was opened from. */
const counted = new WeakSet<Event>();
/** Neither looking for something nor the height of the window is work. */
const NO_WORK = 'input[type="search"], .ams-drawer__heights';

/**
 * For the shared window that draws the panel (injection context). Something typed or chosen in it counts until it is closed, also when its
 * page says nothing: a form that forgets to say so must not lose what a person typed.
 */
export function useTypedWork(window: WorkWindow): void {
  const saves = inject(Saves);
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  /** Each field that was used, and how many saves had gone through by then. */
  const used = new Map<Element, number>();
  const onUse = (event: Event): void => {
    const field = event.target as Element;
    if (counted.has(event) || field.closest(NO_WORK)) return;
    counted.add(event);
    used.set(field, saves.done());
  };
  for (const name of ['input', 'change', CHOSEN]) host.addEventListener(name, onUse);
  effect(() => {
    if (!window.open()) untracked(() => used.clear());
  });
  const isUsed = (): boolean => [...used].some(([field, before]) => !window.staysAfterSave?.() || field.isConnected || saves.done() === before);
  inject(DestroyRef).onDestroy(
    inject(TypedWork).add({
      typed: () => window.open() && (window.dirty() ?? isUsed()),
      busy: () => window.open() && !!window.busy?.(),
    }),
  );
}
