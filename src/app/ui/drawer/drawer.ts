import { CdkTrapFocus } from '@angular/cdk/a11y';
import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, Directive, forwardRef, inject, InjectionToken, input, model, output, Signal, TemplateRef } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AmsIcon } from '@ui/icon/icon';
import { useFocusReturn } from '@ui/overlay/focus-return';
import { useOverlay } from '@ui/overlay/overlay-stack';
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

let drawerIds = 0;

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
 * The scrim is a plain `div` (D4: no `role="button"` — a button containing the whole panel is axe's
 * `nested-interactive`): a click on the backdrop itself (not a bubbled click from the panel) closes, Escape closes an
 * open overlay drawer, and the header's «إغلاق» button is the keyboard control.
 */
@Component({
  selector: 'ams-drawer',
  imports: [CdkTrapFocus, NgTemplateOutlet, RouterLink, AmsIcon, AmsTabs],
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
      <!-- D4 (axe nested-interactive): the backdrop is not a button (it contains the whole panel); a click on it or
           Escape closes, the header's «إغلاق» button is the keyboard control. -->
      <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -- the keyboard closes through Escape (document) and «إغلاق» -->
      <div class="ams-scrim" (click)="onScrimClick($event)">
        <!-- A11Y-2: a modal dialog — named by its title, focus kept inside (CDK trap) and given back to the opener on close. -->
        <div class="ams-drawer" role="dialog" aria-modal="true" [attr.aria-labelledby]="titleId" cdkTrapFocus [cdkTrapFocusAutoCapture]="true">
          <div class="ams-drawer__head">
            <h2 [id]="titleId">{{ title() }}</h2>
            @if (pageLink(); as link) {
              <a class="ams-drawer__open" [routerLink]="link" aria-label="فتح كصفحة" title="فتح كصفحة" data-testid="drawer-page-link">
                <ams-icon name="external" [size]="16" />
              </a>
            }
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
  host: { style: 'display: contents', '(document:keydown.escape)': 'onEscape($event)' },
})
export class AmsDrawer {
  readonly open = input(false);
  readonly title = input<string>('');
  readonly tabs = input<readonly DrawerTab[]>([]);
  readonly activeTabId = model<string>('');
  /** D3/D4: the detail page this drawer's record also has (`/employees/:id`, `/inventory/documents/:type/:id`) — an icon link in the header. */
  readonly pageLink = input<string | null>(null);
  readonly closed = output<void>();

  protected readonly page = inject(AMS_DRAWER_PAGE, { optional: true, skipSelf: true });
  protected readonly pageTabs = computed(() => [...this.tabs(), ...(this.page?.extraTabs() ?? [])].map((t) => ({ id: t.id, label: t.label })));
  protected readonly extraActive = computed(() => {
    const id = this.activeTabId();
    return this.page?.extraTabs().some((t) => t.id === id) ? id : null;
  });

  protected readonly titleId = `ams-drawer-title-${++drawerIds}`;
  /** WEB-7 (C-3): on the overlay stack while open as an overlay — Escape closes only the topmost overlay. */
  private readonly overlay = useOverlay(() => this.open() && !this.page, 'drawer');

  constructor() {
    // CW-6 / C-3: back to the opener row even when the list reloaded (the CDK's own restore covers the rest).
    useFocusReturn(() => this.open() && !this.page);
  }

  /** Escape closes an open overlay drawer (the page mode has nothing to close) — only when it is the topmost overlay
   * (a menu, picker or dialog opened inside it closes first). */
  protected onEscape(event: Event): void {
    if (!this.open() || this.page || !this.overlay.isTop()) return;
    event.preventDefault();
    this.closed.emit();
  }

  protected onScrimClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.closed.emit();
    }
  }
}
