import { afterNextRender, DestroyRef, Directive, ElementRef, inject, input, output } from '@angular/core';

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
 */
@Directive({ selector: '[amsFitRows]' })
export class AmsFitRows {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly rowHeight = input.required<number>();
  readonly reserve = input(0);
  readonly fitRows = output<number>();

  private last: number | null = null;
  private frame = 0;

  constructor() {
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const schedule = () => {
        cancelAnimationFrame(this.frame);
        this.frame = requestAnimationFrame(() => this.measure());
      };
      this.measure();
      window.addEventListener('resize', schedule);
      const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
      observer?.observe(document.body);
      destroy.onDestroy(() => {
        cancelAnimationFrame(this.frame);
        window.removeEventListener('resize', schedule);
        observer?.disconnect();
      });
    });
  }

  private measure(): void {
    const top = this.el.nativeElement.getBoundingClientRect().top + window.scrollY;
    const bar = document.querySelector<HTMLElement>(BOTTOM_BAR);
    const barHeight = bar && getComputedStyle(bar).display !== 'none' ? bar.offsetHeight : 0;
    const count = fitRowCount(window.innerHeight, top, this.reserve() + barHeight, this.rowHeight());
    if (count !== this.last) {
      this.last = count;
      this.fitRows.emit(count);
    }
  }
}
