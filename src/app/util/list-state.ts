import { effect, WritableSignal } from '@angular/core';

/**
 * RVF (review: «رجوع» lost a list's search and extra filters): keeps a list's in-memory filters for this browser tab
 * (`sessionStorage`) and puts them back when the list is created again - so coming back from a record finds the list as
 * it was left. The facets and paging already live in the URL (`FacetQuery`, `PagingQuery`); this covers the rest. Call it
 * in a constructor or field initialiser (it registers an effect). Storage failures are ignored (private mode, quota).
 */
export function keepListState(key: string, signals: Readonly<Record<string, WritableSignal<unknown>>>): void {
  const storageKey = `ams.list.${key}`;
  try {
    const raw = sessionStorage.getItem(storageKey);
    if (raw) {
      const saved = JSON.parse(raw) as Record<string, unknown>;
      for (const [name, s] of Object.entries(signals)) {
        if (Object.prototype.hasOwnProperty.call(saved, name)) s.set(saved[name]);
      }
    }
  } catch {
    // nothing saved, or unreadable - start from the defaults
  }

  effect(() => {
    const snapshot: Record<string, unknown> = {};
    for (const [name, s] of Object.entries(signals)) snapshot[name] = s();
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(snapshot));
    } catch {
      // storage unavailable: the state lives for this page only
    }
  });
}
