import { type Signal, computed, signal } from '@angular/core';

/** What a settings card shows: the saved values under what was typed and not saved yet. */
export interface DraftOver<T extends object> {
  /** Only what was typed since the last save. */
  readonly draft: Signal<Partial<T>>;
  /** The saved values with the draft on top; null until they are in. */
  readonly form: Signal<T | null>;
  /** A typed value differs from its saved one. An empty text and a missing one are the same. */
  readonly changed: Signal<boolean>;
  set<K extends keyof T>(key: K, value: T[K]): void;
  /** After a save. */
  clear(): void;
}

export function draftOver<T extends object>(saved: () => T | null): DraftOver<T> {
  const draft = signal<Partial<T>>({});
  return {
    draft: draft.asReadonly(),
    form: computed(() => {
      const now = saved();
      return now && { ...now, ...draft() };
    }),
    changed: computed(() => {
      const now = saved();
      const typed = draft();
      return !!now && (Object.keys(typed) as (keyof T)[]).some((key) => (typed[key] ?? '') !== (now[key] ?? ''));
    }),
    set: (key, value) => draft.update((d) => ({ ...d, [key]: value })),
    clear: () => draft.set({}),
  };
}
