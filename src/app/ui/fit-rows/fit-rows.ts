import { afterNextRender, DestroyRef, Directive, effect, ElementRef, inject, input, output } from '@angular/core';

/** The part that owns the window's height (`ui/page-frame`), and its look when it scrolls as one. */
const FRAME = '.ams-frame';
const FRAME_SCROLLS = 'ams-frame--tight';
/** The bottom module bar (phone / narrow widths), which covers the page's last 56px. */
const BOTTOM_BAR = '.app-shell__modbar';

/** How many rows of `rowHeight` fit between `top` and the bottom of a `viewport`-tall screen, after `reserve`. */
export function fitRowCount(viewport: number, top: number, reserve: number, rowHeight: number, min = 5, max = 100): number {
  const rows = Math.floor((viewport - top - reserve) / Math.max(1, rowHeight));
  return Math.min(max, Math.max(min, rows));
}

/**
 * BEN-A (fit to screen): put on the element a paged list's rows start in. It measures how many rows of `rowHeight` fit
 * between that element's top and the bottom of the screen (less `reserve` - the pager and the page's bottom padding -
 * and the bottom module bar when it shows) and emits the count on load, on resize and when the page above it changes
 * height. The page itself never scrolls at that size; a larger size picked in the pager scrolls.
 *
 * On a page frame it measures the list's own box instead of the window: the element around the rows, which also holds the pager.
 * `reserve` is then what is not rows in it: the column titles and the pager, whether they show yet or not.
 */
@Directive({ selector: '[amsFitRows]' })
export class AmsFitRows {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly rowHeight = input.required<number>();
  readonly reserve = input(0);
  readonly fitRows = output<number>();

  private last: number | null = null;
  private next = 0;
  private frame: Element | null = null;

  constructor() {
    const destroy = inject(DestroyRef);
    const schedule = () => {
      cancelAnimationFrame(this.next);
      this.next = requestAnimationFrame(() => this.measure());
    };
    // Rows of another height (a table that became cards, once its rows came) in a box that did not change.
    let first = true;
    effect(() => {
      this.rowHeight();
      this.reserve();
      if (!first) schedule();
      first = false;
    });
    afterNextRender(() => {
      this.frame = this.el.nativeElement.closest(FRAME);
      this.measure();
      window.addEventListener('resize', schedule);
      const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
      const box = this.frame ? this.el.nativeElement.parentElement : null;
      observer?.observe(box ?? document.body);
      destroy.onDestroy(() => {
        cancelAnimationFrame(this.next);
        window.removeEventListener('resize', schedule);
        observer?.disconnect();
      });
    });
  }

  private measure(): void {
    const count = this.frame ? this.fitInFrame(this.frame) : this.fitInWindow();
    if (count !== this.last) {
      this.last = count;
      this.fitRows.emit(count);
    }
  }

  /** A frame that scrolls as one has no height of its own to fill: the fewest rows. */
  private fitInFrame(frame: Element): number {
    const height = frame.classList.contains(FRAME_SCROLLS) ? 0 : (this.el.nativeElement.parentElement?.clientHeight ?? 0);
    return fitRowCount(height, 0, this.reserve(), this.rowHeight());
  }

  private fitInWindow(): number {
    const top = this.el.nativeElement.getBoundingClientRect().top + window.scrollY;
    const bar = document.querySelector<HTMLElement>(BOTTOM_BAR);
    const barHeight = bar && getComputedStyle(bar).display !== 'none' ? bar.offsetHeight : 0;
    return fitRowCount(window.innerHeight, top, this.reserve() + barHeight, this.rowHeight());
  }
}
