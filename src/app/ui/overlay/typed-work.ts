import { DestroyRef, Injectable, inject } from '@angular/core';

/**
 * What is typed and not saved in the windows on screen (association_docs#310). A window asks before it is closed, and nothing under it can
 * be pressed, so its page need not know of it. A press on a push comes from outside the app: the shell asks here.
 */
@Injectable({ providedIn: 'root' })
export class TypedWork {
  private readonly windows = new Set<() => boolean>();

  add(isTyped: () => boolean): () => void {
    this.windows.add(isTyped);
    return () => this.windows.delete(isTyped);
  }

  any(): boolean {
    return [...this.windows].some((isTyped) => isTyped());
  }
}

/** For a window that asks before it is closed (injection context): whether it would ask now. */
export function useTypedWork(isTyped: () => boolean): void {
  inject(DestroyRef).onDestroy(inject(TypedWork).add(isTyped));
}
