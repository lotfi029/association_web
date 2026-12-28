import type { ReadyList } from '@ui/list-frame/list-frame';

/**
 * The ready lists of the statuses: «الكل» (the sum) and one per status in `order`, from a `{status: count}` map (missing = 0).
 * A status with no rows is left out once the counts are known, unless it is the chosen one.
 */
export function statusLists(
  order: readonly string[],
  labels: Readonly<Record<string, string>>,
  counts: Readonly<Record<string, number>> | null,
  chosen = 'all',
): readonly ReadyList[] {
  const n = (k: string) => (counts ? (counts[k] ?? 0) : null);
  const all = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : null;
  const shown = order.filter((k) => !counts || (counts[k] ?? 0) > 0 || k === chosen);
  return [{ key: 'all', label: 'الكل', count: all, on: chosen === 'all' }, ...shown.map((k) => ({ key: k, label: labels[k] ?? k, count: n(k), on: k === chosen }))];
}

/** Counts rows per key, of a list the API answers whole. */
export function countBy<T>(rows: readonly T[], key: (r: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) out[key(r)] = (out[key(r)] ?? 0) + 1;
  return out;
}

/** Case-insensitive client search over a row's texts (a list the API answers whole). */
export function matchesSearch(search: string, ...texts: readonly (string | null | undefined)[]): boolean {
  if (!search) return true;
  const q = search.toLowerCase();
  return texts.some((t) => !!t && t.toLowerCase().includes(q));
}

/** Whether a row with `isActive` passes the chosen state. */
export function activeMatch(chip: string, isActive: boolean): boolean {
  return chip === 'all' || (chip === 'active') === isActive;
}
