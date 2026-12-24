import { CdkTrapFocus } from '@angular/cdk/a11y';
import { Component, DestroyRef, ElementRef, computed, inject, input, signal, viewChild } from '@angular/core';
import { AmsIcon } from '@ui/icon/icon';
import { useOverlay } from '@ui/overlay/overlay-stack';

let ids = 0;

/** The phone breakpoint (`bp-phone` in `_breakpoints.scss`): below it the filters fold into the sheet. */
const PHONE_QUERY = '(max-width: 560px)';

/**
 * PHONE (owner request 2026-11-19): a list's filters, folded on a phone. Wrap the filter controls of a toolbar (never
 * its search box, which stays visible):
 * - above `bp-phone` nothing changes - the wrapper is `display: contents`, so the controls stay in the toolbar's own
 *   layout exactly as before;
 * - below it the controls are hidden behind one «فلترة (n)» button, which opens them as a bottom sheet (focus trapped,
 *   Escape through the overlay stack, focus back to the button). The controls never move in the DOM, so every binding
 *   and every proof that reads them keeps working; a change applies at once, as it does on desktop, and «عرض النتائج»
 *   only closes the sheet.
 * (n) counts the controls that differ from their first option / are not empty, read from the DOM on every change. A host
 * whose filters have defaults gives the count itself (`activeCount`).
 */
@Component({
  selector: 'ams-phone-filters',
  imports: [CdkTrapFocus, AmsIcon],
  template: `
    <button #opener type="button" class="ams-pf__open" data-testid="phone-filters-open" [attr.aria-expanded]="open()" (click)="show()">
      <ams-icon name="sliders" [size]="16" />{{ label() }}
      @if (shownCount() > 0) {
        <span class="ams-pf__n num">{{ shownCount() }}</span>
      }
    </button>
    @if (open()) {
      <button type="button" class="ams-pf__scrim" tabindex="-1" aria-label="إغلاق" (click)="hide()"></button>
    }
    <div
      class="ams-pf"
      [class.ams-pf--open]="open()"
      [attr.role]="open() ? 'dialog' : null"
      [attr.aria-modal]="open() ? 'true' : null"
      [attr.aria-labelledby]="open() ? titleId : null"
      [cdkTrapFocus]="open()"
    >
      <header class="ams-pf__head">
        <h2 [id]="titleId">{{ heading() ?? label() }}</h2>
        <button type="button" class="ams-pf__close" aria-label="إغلاق" (click)="hide()"><ams-icon name="x" [size]="18" /></button>
      </header>
      <div #body class="ams-pf__body"><ng-content /></div>
      <footer class="ams-pf__foot">
        <button type="button" class="ams-pf__done" data-testid="phone-filters-done" (click)="hide()">عرض النتائج</button>
      </footer>
    </div>
  `,
  styleUrl: './phone-filters.scss',
  host: { class: 'ams-pf-host', '(keydown.escape)': 'onEscape($event)', '(change)': 'recount()', '(input)': 'recount()' },
})
export class AmsPhoneFilters {
  readonly label = input('فلترة');
  /** The sheet's title; the button's label when not given. */
  readonly heading = input<string | null>(null);
  readonly activeCount = input<number | null>(null);

  protected readonly open = signal(false);
  private readonly count = signal(0);
  protected readonly shownCount = computed(() => this.activeCount() ?? this.count());
  protected readonly titleId = `ams-pf-title-${++ids}`;
  private readonly opener = viewChild.required<ElementRef<HTMLButtonElement>>('opener');
  private readonly body = viewChild.required<ElementRef<HTMLElement>>('body');
  private readonly overlay = useOverlay(() => this.open(), 'phone-filters');

  constructor() {
    // A resize past the phone width closes the sheet (the controls are back in the toolbar there).
    const media = typeof matchMedia === 'undefined' ? null : matchMedia(PHONE_QUERY);
    const onChange = (e: MediaQueryListEvent): void => {
      if (!e.matches) this.open.set(false);
    };
    media?.addEventListener('change', onChange);
    inject(DestroyRef).onDestroy(() => media?.removeEventListener('change', onChange));
    queueMicrotask(() => this.recount());
  }

  protected show(): void {
    this.recount();
    this.open.set(true);
    queueMicrotask(() => this.body().nativeElement.querySelector<HTMLElement>('select, input, button')?.focus());
  }

  protected hide(): void {
    if (!this.open()) return;
    this.open.set(false);
    this.recount();
    this.opener().nativeElement.focus();
  }

  protected onEscape(event: Event): void {
    if (!this.open() || !this.overlay.isTop()) return;
    event.stopPropagation();
    event.preventDefault();
    this.hide();
  }

  /** The controls that hold a choice: a select past its first option, a filled text/date box, a ticked box. */
  protected recount(): void {
    const root = this.body()?.nativeElement;
    if (!root) return;
    let n = 0;
    root.querySelectorAll('select').forEach((s) => {
      if (s.selectedIndex > 0) n++;
    });
    root.querySelectorAll<HTMLInputElement>('input').forEach((i) => {
      if (i.type === 'checkbox' || i.type === 'radio') {
        if (i.checked !== i.defaultChecked) n++;
      } else if (i.value.trim() !== '') n++;
    });
    this.count.set(n);
  }
}
