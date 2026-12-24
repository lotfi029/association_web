/** What a row is ordered by; null = the row has no such value. A date is given as its time (`timeOf`). */
export type SortValue = string | number | null | undefined;

/** An ISO date, month or instant as a number to order by. */
export function timeOf(iso: string | null | undefined): number | null {
  const time = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(time) ? null : time;
}

/** «—» is how every screen shows a value that is not there. */
const isEmpty = (value: SortValue): value is null | undefined => value === null || value === undefined || value === '' || value === '—';

/** The rows in order of `valueOf`: numbers as numbers, text as Arabic text, a missing value last in both directions, equal
 * rows as they came. */
export function sortRows<T>(rows: readonly T[], valueOf: (row: T) => SortValue, descending: boolean): readonly T[] {
  const turn = descending ? -1 : 1;
  return rows
    .map((row) => ({ row, value: valueOf(row) }))
    .sort((a, b) => {
      if (isEmpty(a.value) || isEmpty(b.value)) return Number(isEmpty(a.value)) - Number(isEmpty(b.value));
      if (typeof a.value === 'number' && typeof b.value === 'number') return turn * (a.value - b.value);
      return turn * String(a.value).localeCompare(String(b.value), 'ar', { numeric: true });
    })
    .map((x) => x.row);
}
