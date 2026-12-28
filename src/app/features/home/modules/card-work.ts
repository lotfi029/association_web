import type { WaitingWork } from '@core/nav/waiting-work';

/** How many kinds of work a card shows; the rest are behind «الكل». */
const SHOWN = 2;

/** Of the kinds of work that wait in one module: the largest ones, and how many kinds are left when the window has room for `fits`
 * rows (`null` = for all). Equal counts keep the order of the menu. */
export function cardWork(rows: readonly WaitingWork[], fits: number | null = null): { readonly top: readonly WaitingWork[]; readonly more: number } {
  const top = [...rows].sort((a, b) => b.count - a.count).slice(0, SHOWN);
  return { top, more: rows.length - Math.min(top.length, fits ?? SHOWN) };
}