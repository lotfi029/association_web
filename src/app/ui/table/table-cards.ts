import { afterNextRender, computed, DestroyRef, Directive, ElementRef, inject, signal } from '@angular/core';
import { Paper } from '@util/paper';

/**
 * For a table written by hand, inside a record or a window (a list is an `ams-table`): it never scrolls to the side. As soon as it needs more
 * than the room it is in, each row is a card of «title: value» lines, whatever the width of the window, and it is a table again when the room is there. On
 * paper it is always a table. The titles come from its own `<thead>`; the first cell of a row is the card's name and says none.
 * Its rows have one height, and its column titles stay while the window's content moves. The look is in `styles/_phone.scss`.
 */
@Directive({ selector: 'table[amsCards]', host: { class: 'ams-fits', '[class.ams-cards]': 'cards()' } })
export class AmsTableCards {
  private readonly table = inject<ElementRef<HTMLTableElement>>(ElementRef).nativeElement;
  private readonly onPaper = inject(Paper).on;
  /** The width it needs, while it has less. */
  private readonly needs = signal<number | null>(null);
  protected readonly cards = computed(() => this.needs() !== null && !this.onPaper());

  constructor() {
    const destroyed = inject(DestroyRef);
    afterNextRender(() => {
      const room = this.table.parentElement;
      if (!room || typeof ResizeObserver === 'undefined') return;
      const fit = (): void => {
        this.nameCells();
        this.fit(room);
      };
      const size = new ResizeObserver(fit);
      size.observe(room);
      const rows = new MutationObserver(fit);
      rows.observe(this.table, { childList: true, subtree: true, characterData: true });
      destroyed.onDestroy(() => {
        size.disconnect();
        rows.disconnect();
      });
      fit();
    });
  }

  private fit(room: HTMLElement): void {
    const has = room.clientWidth;
    if (!has || this.onPaper()) return;
    const needs = this.needs();
    if (needs !== null) {
      if (has >= needs) this.needs.set(null);
    } else if (this.table.offsetWidth > has + 1) this.needs.set(this.table.offsetWidth);
  }

  /** Each cell says the title of its column (`data-label`), but the first one, and one that goes across. */
  private nameCells(): void {
    const titles = [...(this.table.tHead?.rows[0]?.cells ?? [])].map((c) => c.textContent.trim());
    for (const row of [...this.table.tBodies, ...(this.table.tFoot ? [this.table.tFoot] : [])].flatMap((b) => [...b.rows])) {
      for (const cell of [...row.cells].slice(1)) {
        const title = cell.colSpan === 1 ? titles[cell.cellIndex] : '';
        if (title && cell.dataset['label'] !== title) cell.dataset['label'] = title;
      }
    }
  }
}
