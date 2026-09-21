import { Component, input, model, output } from '@angular/core';

export interface DrawerTab {
  readonly id: string;
  readonly label: string;
}

/**
 * Ported from the prototype's .scrim/.drawer/.drawer-head/.tabs/.drawer-body — 560px wide
 * (verbatim from the source, not the 520px an earlier draft of this plan had; see G2's
 * correction). One of exactly two components allowed a shadow (with the column popover) — G2's
 * rule that only floating elements get one.
 *
 * G2b (R3) fixes over the prototype's own CSS: a flex column instead of the prototype's
 * `.tabs{top:69px}` magic number (so the header height can never drift out of sync with the
 * pinned tab strip), `100dvh` instead of `100vh` (mobile browser chrome), and full-screen at
 * ≤560px instead of a fixed 560px drawer that would overflow a 390px phone.
 *
 * The scrim is a `div` (not a `button` — it hosts the drawer panel, and a `<button>` cannot
 * legally contain another `<button>`, which the tab strip and close button both are) made
 * keyboard-operable explicitly: `role="button"`, `tabindex="0"`, click closes only when the
 * click target is the backdrop itself (not a bubbled click from inside the panel), Enter/Escape
 * close from the keyboard.
 */
@Component({
  selector: 'ams-drawer',
  template: `
    @if (open()) {
      <div
        class="ams-scrim"
        role="button"
        tabindex="0"
        aria-label="إغلاق"
        (click)="onScrimClick($event)"
        (keydown.enter)="closed.emit()"
        (keydown.escape)="closed.emit()"
      >
        <div class="ams-drawer">
          <div class="ams-drawer__head">
            <h2>{{ title() }}</h2>
            <button class="ams-drawer__close" type="button" (click)="closed.emit()" aria-label="إغلاق">
              <ng-content select="[amsDrawerCloseIcon]" />
            </button>
          </div>

          @if (tabs().length) {
            <div class="ams-drawer__tabs" role="tablist">
              @for (tab of tabs(); track tab.id) {
                <button
                  type="button"
                  role="tab"
                  [attr.aria-selected]="activeTabId() === tab.id"
                  (click)="activeTabId.set(tab.id)"
                >
                  {{ tab.label }}
                </button>
              }
            </div>
          }

          <div class="ams-drawer__body">
            <ng-content />
          </div>
        </div>
      </div>
    }
  `,
  styleUrl: './drawer.scss',
  host: { style: 'display: contents' },
})
export class AmsDrawer {
  readonly open = input(false);
  readonly title = input<string>('');
  readonly tabs = input<readonly DrawerTab[]>([]);
  readonly activeTabId = model<string>('');
  readonly closed = output<void>();

  protected onScrimClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.closed.emit();
    }
  }
}
