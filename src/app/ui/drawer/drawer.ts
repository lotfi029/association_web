import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, Directive, forwardRef, inject, InjectionToken, input, model, output, Signal, TemplateRef } from '@angular/core';
import { AmsTabs } from '@ui/tabs/tabs';

export interface DrawerTab {
  readonly id: string;
  readonly label: string;
}

/**
 * D3 (design v2, «a page with the tabs of today's drawer»): a detail page (`/employees/:id`, the roles pane, …) wraps one
 * of today's drawer components in an element carrying `amsDrawerPage`, and that drawer renders **inline** — no scrim,
 * no header (the page has its own), the tabs as the v2 tab strip — so every tab, action and form of the drawer is the
 * page's, unchanged. `extraTabs` / `extra` add the page's own tabs after the drawer's (e.g. the per-employee
 * overrides); while one is active the drawer body is empty and `extra` renders with the tab id. Only the first drawer
 * inside the wrapper is inline — a drawer opened from inside it stays an overlay.
 */
export interface DrawerPageHost {
  readonly extraTabs: Signal<readonly DrawerTab[]>;
  readonly extra: Signal<TemplateRef<{ $implicit: string }> | null | undefined>;
}

export const AMS_DRAWER_PAGE = new InjectionToken<DrawerPageHost | null>('AMS_DRAWER_PAGE');

@Directive({
  selector: '[amsDrawerPage]',
  providers: [{ provide: AMS_DRAWER_PAGE, useExisting: forwardRef(() => AmsDrawerPage) }],
})
export class AmsDrawerPage implements DrawerPageHost {
  readonly extraTabs = input<readonly DrawerTab[]>([]);
  readonly extra = input<TemplateRef<{ $implicit: string }> | null>(null);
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
  imports: [NgTemplateOutlet, AmsTabs],
  // A drawer opened from inside an inline one is an overlay again.
  providers: [{ provide: AMS_DRAWER_PAGE, useValue: null }],
  template: `
    <ng-template #body><ng-content /></ng-template>
    <ng-template #closeIcon><ng-content select="[amsDrawerCloseIcon]" /></ng-template>
    @if (page) {
      @if (open()) {
        <section class="ams-drawer ams-drawer--page" [attr.aria-label]="title()">
          @if (pageTabs().length > 1) {
            <ams-tabs label="أقسام الملف" [tabs]="pageTabs()" [active]="activeTabId()" (activeChange)="activeTabId.set($event)" />
          }
          <div class="ams-drawer__body">
            <ng-container [ngTemplateOutlet]="body" />
            @if (extraActive(); as id) {
              @if (page.extra(); as tpl) {
                <ng-container [ngTemplateOutlet]="tpl" [ngTemplateOutletContext]="{ $implicit: id }" />
              }
            }
          </div>
        </section>
      }
    } @else if (open()) {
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
              <ng-container [ngTemplateOutlet]="closeIcon" />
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
            <ng-container [ngTemplateOutlet]="body" />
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

  protected readonly page = inject(AMS_DRAWER_PAGE, { optional: true, skipSelf: true });
  protected readonly pageTabs = computed(() => [...this.tabs(), ...(this.page?.extraTabs() ?? [])].map((t) => ({ id: t.id, label: t.label })));
  protected readonly extraActive = computed(() => {
    const id = this.activeTabId();
    return this.page?.extraTabs().some((t) => t.id === id) ? id : null;
  });

  protected onScrimClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.closed.emit();
    }
  }
}
