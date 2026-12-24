import { afterRenderEffect, Component, computed, DestroyRef, ElementRef, inject, input, model, signal, viewChild, viewChildren } from '@angular/core';

export interface TabItem {
  readonly id: string;
  readonly label: string;
  /** Optional count chip; `null`/`undefined` hides it. */
  readonly count?: number | null;
}

/**
 * Design v2 tabs (DesignSystem artboard «التبويبات والمؤشرات»): an ARIA tablist, 44px tabs, gap 24, the active tab in
 * --accent with a 2px underline, an Inter count chip. Arrow keys move between tabs (RTL: ArrowLeft = next), Home/End
 * jump. Each tab is `id="tab-<id>"`; with `[panels]="true"` it also controls `tabpanel-<id>`, which the page renders.
 */
@Component({
  selector: 'ams-tabs',
  template: `
    @if (phoneSelect()) {
      <!-- RD2 (U4/D11): below bp-phone the tabs are one select «القسم» (the tablist is hidden there by CSS). -->
      <label class="ams-tabs__select">
        <span>{{ selectLabel() }}</span>
        <select class="ams-field" data-testid="tabs-select" (change)="active.set($any($event.target).value)">
          @for (tab of tabs(); track tab.id) {
            <option [value]="tab.id" [selected]="tab.id === active()">{{ tab.label }}@if (tab.count !== null && tab.count !== undefined) { ({{ tab.count }})}</option>
          }
        </select>
      </label>
    }
    <div
      #strip
      class="ams-tabs"
      [class.ams-tabs--phone-hidden]="phoneSelect()"
      [class.ams-tabs--more-start]="moreStart()"
      [class.ams-tabs--more-end]="moreEnd()"
      role="tablist"
      [attr.aria-label]="label()"
      (scroll)="measure()"
    >
      @for (tab of tabs(); track tab.id; let i = $index) {
        <button
          #tabButton
          type="button"
          role="tab"
          class="ams-tabs__tab"
          [id]="'tab-' + idPrefix() + tab.id"
          [attr.data-tab-id]="idPrefix() ? null : tab.id"
          [attr.data-inner-tab-id]="idPrefix() ? tab.id : null"
          [attr.aria-selected]="tab.id === active()"
          [attr.aria-controls]="panels() ? 'tabpanel-' + idPrefix() + tab.id : null"
          [attr.tabindex]="i === focusable() ? 0 : -1"
          (click)="active.set(tab.id)"
          (keydown)="onKey($event, i)"
        >
          {{ tab.label }}
          @if (tab.count !== null && tab.count !== undefined) {
            <span class="ams-tabs__count num">{{ tab.count }}</span>
          }
        </button>
      }
    </div>
  `,
  styleUrl: './tabs.scss',
  host: { style: 'display: block' },
})
export class AmsTabs {
  readonly tabs = input.required<readonly TabItem[]>();
  readonly active = model<string>('');
  readonly label = input<string>('');
  /** True when the page renders `role="tabpanel"` elements with `id="tabpanel-<id>"` (then each tab controls one). */
  readonly panels = input(false);
  /** R2W2: a tab strip nested inside a hub page (a card's sections) — its ids get this prefix (no clash with the
   * page's `tab-<id>`) and it carries `data-inner-tab-id` instead of `data-tab-id` (the page's tabs only). */
  readonly idPrefix = input('');
  /** RD2 (U4): below `bp-phone` show a select instead of the tab strip (a page with many tabs - the family page). */
  readonly phoneSelect = input(false);
  readonly selectLabel = input('القسم');

  /** The tab the keyboard reaches: the active one, or the first while none is (a search that covers every tab). */
  protected readonly focusable = computed(() => Math.max(0, this.tabs().findIndex((t) => t.id === this.active())));

  private readonly buttons = viewChildren<ElementRef<HTMLButtonElement>>('tabButton');
  private readonly strip = viewChild.required<ElementRef<HTMLElement>>('strip');

  /** PHONE: a strip wider than the screen fades at the side that hides more tabs (RTL: start = right). */
  protected readonly moreStart = signal(false);
  protected readonly moreEnd = signal(false);

  constructor() {
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.measure());
    inject(DestroyRef).onDestroy(() => resize?.disconnect());
    afterRenderEffect(() => {
      const el = this.strip().nativeElement;
      resize?.observe(el);
      // Keep the chosen tab on screen when the strip scrolls (a deep link to the last tab of a long strip).
      const index = this.tabs().findIndex((t) => t.id === this.active());
      const button = index >= 0 ? this.buttons()[index]?.nativeElement : undefined;
      if (button && el.scrollWidth > el.clientWidth) button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      this.measure();
    });
  }

  protected measure(): void {
    const el = this.strip().nativeElement;
    const scrolled = Math.abs(el.scrollLeft);
    this.moreStart.set(scrolled > 1);
    this.moreEnd.set(scrolled + el.clientWidth < el.scrollWidth - 1);
  }

  protected onKey(event: KeyboardEvent, index: number): void {
    const count = this.tabs().length;
    let next = -1;
    if (event.key === 'ArrowLeft') next = (index + 1) % count;
    else if (event.key === 'ArrowRight') next = (index - 1 + count) % count;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = count - 1;
    if (next < 0) return;
    event.preventDefault();
    this.active.set(this.tabs()[next].id);
    this.buttons()[next]?.nativeElement.focus();
  }
}
