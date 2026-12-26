import { computed, effect, untracked, type Signal } from '@angular/core';
import { safeHttpResource } from '@util/safe-resource';
import type { FundCheck } from './models/fund-check.model';

/** A saved record that can still send money: the address of its own read, and the record as it was last read. */
export interface FundCheckSource {
  readonly url: string;
  readonly record: object;
}

/**
 * association_docs#138: the fund check of the record a window shows, asked at the record's own address (`<url>/fund-check`,
 * the same permission as the record's read, so whoever sees the record gets no 403) and asked again each time the record is
 * read again. Null while there is no record to ask about, before the answer, when there is nothing to check (204) and when
 * the read fails: the window is then as it was without it. Call in an injection context.
 */
export function fundCheck(source: () => FundCheckSource | null): Signal<FundCheck | null> {
  const url = computed(() => source()?.url);
  const check = safeHttpResource<FundCheck | null>(() => {
    const record = url();
    return record ? `${record}/fund-check` : undefined;
  });
  const record = computed(() => source()?.record);
  // The first reading of a record does nothing here: its check is already on its way.
  effect(() => {
    if (record()) untracked(() => check.reload());
  });
  return computed(() => check.value() ?? null);
}
