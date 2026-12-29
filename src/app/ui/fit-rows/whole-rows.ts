import { afterNextRender, DestroyRef, Directive, ElementRef, inject } from '@angular/core';

/** The height that ends an area of `height` px at the last row standing whole in it; `null` when no row crosses its end, or when none would be left. */
export function wholeRowsHeight(height: number, rows: readonly { readonly top: number; readonly bottom: number }[]): number | null {
  const crossing = rows.findIndex((r) => r.top < height - 1 && r.bottom > height + 1);
  return crossing > 0 ? Math.ceil(rows[crossing].top) : null;
}

/** What an area leaves empty under its last whole row, in px. The page frame counts it as the area's own. */
const left = new WeakMap<Element, number>();
export const leftUnderRows = (area: Element): number => left.get(area) ?? 0;

/**
 * Put on the part of a list that scrolls: it opens with whole rows, so none is cut in its middle over the pager (association_docs#232). What is left of a row's height stays
 * empty under them, and the pager keeps its place. Only for the rows of a table: a card on a phone is higher than what is left, and one cut at the end says that there is more.
 */
@Directive({ selector: '[amsWholeRows]' })
export class AmsWholeRows {
  private readonly area = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    const destroyed = inject(DestroyRef);
    afterNextRender(() => {
      const around = this.area.parentElement;
      if (!around || typeof ResizeObserver === 'undefined') return;
      let next = 0;
      const schedule = (): void => {
        cancelAnimationFrame(next);
        next = requestAnimationFrame(() => this.fit());
      };
      const size = new ResizeObserver(schedule);
      size.observe(around);
      size.observe(this.area); // what stands over it may grow
      // The column titles may turn from two lines to one after the rows came: neither the area nor what is in it changes then, only the table's height.
      const tables = (): void => this.area.querySelectorAll('table').forEach((t) => size.observe(t));
      tables();
      const rows = new MutationObserver(() => {
        tables();
        schedule();
      });
      rows.observe(this.area, { childList: true, subtree: true });
      destroyed.onDestroy(() => {
        cancelAnimationFrame(next);
        size.disconnect();
        rows.disconnect();
      });
    });
  }

  private fit(): void {
    const { area } = this;
    area.style.marginBottom = '';
    left.delete(area);
    if (area.scrollHeight <= area.clientHeight + 1 || !/auto|scroll/.test(getComputedStyle(area).overflowY)) return;
    const start = area.getBoundingClientRect().top - area.scrollTop;
    const rows = [...area.querySelectorAll('tbody > tr')].map((r) => r.getBoundingClientRect()).filter((r) => r.height > 0).map((r) => ({ top: r.top - start, bottom: r.bottom - start }));
    // Rows drawn as cards (a phone, a narrow place) are no rows of a table.
    if (area.querySelector('.ams-cards-phone, .ams-cards') && window.innerWidth <= 560) return;
    const height = wholeRowsHeight(area.clientHeight, rows);
    if (height === null) return;
    const rest = area.clientHeight - height;
    left.set(area, rest);
    area.style.marginBottom = `${rest + (parseFloat(getComputedStyle(area).marginBottom) || 0)}px`;
  }
}
