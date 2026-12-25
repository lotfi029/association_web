import { type Signal, signal } from '@angular/core';

/** What an `ams-entity-picker` shows (`[failure]`) when the search itself failed: «لا نتائج» would be untrue. */
export const SEARCH_FAILED = 'تعذّر البحث. عدّل الكلمة للمحاولة مرة أخرى.';

export interface LatestSearch<T> {
  readonly found: Signal<readonly T[]>;
  readonly searching: Signal<boolean>;
  /** Why the last search found nothing, when it failed. */
  readonly failure: Signal<string | null>;
  search(text: string): Promise<void>;
  /** Empties the list; an answer still on its way does not fill it again. */
  clear(): void;
}

/** The search behind a picker: only the answer to the last thing typed is shown, whatever order the answers come in. */
export function latestSearch<T>(find: (text: string) => Promise<readonly T[]>): LatestSearch<T> {
  const found = signal<readonly T[]>([]);
  const searching = signal(false);
  const failure = signal<string | null>(null);
  let last = 0;
  const show = (rows: readonly T[], why: string | null): void => {
    found.set(rows);
    failure.set(why);
    searching.set(false);
  };
  return {
    found: found.asReadonly(),
    searching: searching.asReadonly(),
    failure: failure.asReadonly(),
    async search(text) {
      const mine = ++last;
      searching.set(true);
      failure.set(null);
      try {
        const rows = await find(text);
        if (mine === last) show(rows, null);
      } catch {
        if (mine === last) show([], SEARCH_FAILED);
      }
    },
    clear() {
      last++;
      show([], null);
    },
  };
}
