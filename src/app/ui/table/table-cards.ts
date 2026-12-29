import { afterNextRender, computed, DestroyRef, Directive, ElementRef, inject, signal } from '@angular/core';
import { Paper } from '@util/paper';

/** From this width of the window, and with this much room, a table stays a table, like `ams-table`. */
const DESKTOP = 1181;
const TABLE_ROOM = 760;
/** The most a text may take there, in px: the widest with which the table fits. */
const CELLS = [320, 240, 180, 130, 100];

/**
 * For a table written by hand, inside a record or a window (a list is an `ams-table`): it never scrolls to the side. As soon as it needs more
 * than the room it is in, each row is a card of «title: value» lines, whatever the width of the window, and it is a table again when the room is there. On
 * paper it is always a table. With a table's room on a desktop its long texts are cut with «…» first, and only then is it cards.
 * The titles come from its own `<thead>`; the first cell of a row is the card's name and says none.
 * Its rows have one height, and its column titles stay while the window's content moves. The look is in `styles/_phone.scss`.
 */
@Directive({ selector: 'table[amsCards]', host: { class: 'ams-fits', '[class.ams-cards]': 'cards()' } })
export class AmsTableCards {
  private readonly table = inject<ElementRef<HTMLTableElement>>(ElementRef).nativeElement;
  private readonly onPaper = inject(Paper).on;
  /** The cells whose `title` is from here, and follows their text. */
  private readonly titled = new WeakSet<Element>();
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
    const around = getComputedStyle(room);
    const has = room.clientWidth - (parseFloat(around.paddingLeft) || 0) - (parseFloat(around.paddingRight) || 0);
    if (has <= 0 || this.onPaper()) return;
    const needs = this.needs();
    if (needs !== null) {
      if (has >= needs) this.needs.set(null);
      return;
    }
    const { table } = this;
    table.classList.remove('ams-fits--cut');
    const whole = table.offsetWidth;
    if (whole <= has + 1) return;
    if (window.innerWidth >= DESKTOP && has >= TABLE_ROOM) {
      table.classList.add('ams-fits--cut');
      // An amount is never cut; a number with a long unit is, in the unit.
      const fits = CELLS.some((px) => {
        table.style.setProperty('--cell', `${px}px`);
        return table.offsetWidth <= has + 1;
      });
      if (fits) {
        this.titleCells();
        return;
      }
      table.classList.remove('ams-fits--cut');
    }
    this.needs.set(whole);
  }

  /** A text that is cut says itself whole where the mouse rests on it. */
  private titleCells(): void {
    for (const cell of [...this.table.tBodies].flatMap((b) => [...b.rows]).flatMap((r) => [...r.cells])) {
      if ((cell.title && !this.titled.has(cell)) || cell.querySelector('button, input, select')) continue;
      this.titled.add(cell);
      cell.title = cell.textContent.replace(/\s+/g, ' ').trim();
    }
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
