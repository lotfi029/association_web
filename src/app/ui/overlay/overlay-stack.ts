import { DestroyRef, Injectable, effect, inject, untracked } from '@angular/core';

/**
 * CR-WEB (WEB-7, C-3): which overlay is on top. Every overlay that closes on Escape — the drawer, the reason dialog, the
 * search dialog, a menu button, an entity-picker panel — pushes itself while it is open and pops when it
 * closes. A `document:keydown.escape` handler acts only when its own overlay is on top, so one Escape closes exactly one
 * overlay: the open menu inside a drawer first, the drawer with the next Escape. Document listeners fire in registration
 * order, so `defaultPrevented` alone can't decide this; the stack does. The pop runs in an effect — after the Escape
 * event has reached every listener — so a lower overlay never sees itself on top during the same keypress.
 */
@Injectable({ providedIn: 'root' })
export class OverlayStack {
  private readonly stack: symbol[] = [];

  push(id: symbol): void {
    this.pop(id);
    this.stack.push(id);
  }

  pop(id: symbol): void {
    const i = this.stack.indexOf(id);
    if (i >= 0) this.stack.splice(i, 1);
  }

  /** Nothing lies over the page. */
  isEmpty(): boolean {
    return this.stack.length === 0;
  }

  isTop(id: symbol): boolean {
    return this.stack.length > 0 && this.stack[this.stack.length - 1] === id;
  }
}

/** Registers the calling overlay (injection context): on the stack while `open()` is true; `isTop()` for its Escape. */
export function useOverlay(open: () => boolean, name = 'overlay'): { readonly isTop: () => boolean } {
  const stack = inject(OverlayStack);
  const id = Symbol(name);
  effect(() => {
    const isOpen = open();
    untracked(() => (isOpen ? stack.push(id) : stack.pop(id)));
  });
  inject(DestroyRef).onDestroy(() => stack.pop(id));
  return { isTop: () => stack.isTop(id) };
}
