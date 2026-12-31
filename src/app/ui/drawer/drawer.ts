import { CdkTrapFocus } from '@angular/cdk/a11y';
import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, DestroyRef, effect, ElementRef, inject, input, model, output, type Provider, signal, type TemplateRef, untracked, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AmsIcon } from '@ui/icon/icon';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { useFocusReturn } from '@ui/overlay/focus-return';
import { useOverlay } from '@ui/overlay/overlay-stack';
import { useTypedWork } from '@ui/overlay/typed-work';
import { AMS_PAGE_AROUND, AMS_PAGE_FRAME, givesFrame } from '@ui/page-frame/page-frame';
import { AmsSegmented, SegmentOption } from '@ui/segmented/segmented';
import { AmsTabs } from '@ui/tabs/tabs';
import { AMS_DRAWER_PAGE, DrawerTab } from './drawer-page';
import { createWindowSize, OPEN_PAGE_HINT, WIN, WindowInitialSize } from './window-size';

export { AMS_DRAWER_PAGE, AmsDrawerPage, type DrawerPageHost, type DrawerTab } from './drawer-page';

/** What a window gives its content: nothing in it is a part of the page under the window. */
export const NOT_THE_PAGE: Provider[] = [AMS_DRAWER_PAGE, AMS_PAGE_FRAME, AMS_PAGE_AROUND].map((provide) => ({ provide, useValue: null }));

let drawerIds = 0;

/** FRD: one chip of the window's header band. */
export interface DrawerChip {
  readonly label: string;
  readonly tone?: PillVariant | null;
}

/**
 * SFW (side floating window, option A): the overlay is a floating window at the inline end (the left in RTL, opposite
 * the sidebar), sized by `window-size.ts`. The grip on its inner edge resizes it (pointer, arrows, Home / End,
 * double-click); the size is remembered per `sizeKey`. Full size is never a window: «فتح كصفحة», or dragging past the
 * largest size, opens `pageLink` (`openAsPage`). On a phone it is a bottom sheet with two heights. The inline page mode
 * (`amsDrawerPage`) is unchanged: no grip, no button, full width.
 *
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
  imports: [CdkTrapFocus, NgTemplateOutlet, RouterLink, AmsIcon, AmsPill, AmsSegmented, AmsTabs],
  // A drawer opened from inside an inline one is an overlay again, and what is in a window is not on the page's frame.
  providers: NOT_THE_PAGE,
  template: `
    <ng-template #body><ng-content /></ng-template>
    <ng-template #figure><ng-content select="[amsDrawerFigure]" /></ng-template>
    <ng-template #foot><ng-content select="[amsDrawerFoot]" /></ng-template>
    <ng-template #sub><ng-content select="[amsDrawerSub]" /></ng-template>
    <!-- What the record asks for now, above its tabs. -->
    <ng-template #lead><ng-content select="[amsDrawerLead]" /></ng-template>
    <!-- On a page frame these three stay in the frame's top, and only the content scrolls. -->
    <ng-template #frameLead><div class="ams-drawer__lead ams-drawer__lead--frame"><ng-container [ngTemplateOutlet]="lead" /></div></ng-template>
    <ng-template #tabStrip><ams-tabs label="أقسام الملف" [tabs]="pageTabs()" [active]="activeTabId()" (activeChange)="activeTabId.set($event)" /></ng-template>
    <ng-template #ends><div class="ams-drawer__foot ams-drawer__foot--frame ams-main"><ng-container [ngTemplateOutlet]="foot" /></div></ng-template>
    @if (page) {
      @if (open()) {
        <section class="ams-drawer ams-drawer--page" [attr.aria-label]="title()">
          @if (!frame) {
            <div class="ams-drawer__lead"><ng-container [ngTemplateOutlet]="lead" /></div>
          }
          @if (pageTabs().length > 1 && !frame) {
            <ng-container [ngTemplateOutlet]="tabStrip" />
          }
          <div class="ams-drawer__body">
            <ng-container [ngTemplateOutlet]="body" />
            @if (extraActive(); as id) {
              @if (page.extra(); as tpl) {
                <ng-container [ngTemplateOutlet]="tpl" [ngTemplateOutletContext]="{ $implicit: id }" />
              }
            }
          </div>
          @if (!frame) {
            <div class="ams-drawer__foot ams-drawer__foot--page"><ng-container [ngTemplateOutlet]="foot" /></div>
          }
        </section>
      }
    } @else if (open() && !leaving()) {
      <!-- D4 (axe nested-interactive): the backdrop is not a button (it contains the whole panel); a click on it or
           Escape closes, the header's «إغلاق» button is the keyboard control. -->
      <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -- the keyboard closes through Escape (document) and «إغلاق» -->
      <div class="ams-scrim" [class.ams-scrim--phone]="win.mode() === 'phone'" (click)="onScrimClick($event)">
        <!-- A11Y-2: a modal dialog — named by its title, focus kept inside (CDK trap) and given back to the opener on close. -->
        <div
          #panel
          class="ams-drawer"
          [class.ams-drawer--sheet]="win.mode() === 'phone'"
          [class.ams-drawer--full]="fillsPhone()"
          [class.ams-drawer--narrow]="narrow()"
          [class.is-dragging]="win.dragging()"
          [style.--win-w.px]="win.mode() === 'phone' ? null : win.size()"
          [style.--win-h]="fillsPhone() ? '100dvh' : win.mode() === 'phone' ? win.size() + 'dvh' : null"
          role="dialog"
          aria-modal="true"
          [attr.aria-labelledby]="titleId"
          [attr.aria-describedby]="describedBy()"
          cdkTrapFocus
          [cdkTrapFocusAutoCapture]="true"
          data-testid="drawer-window"
        >
          @if (win.dragging()) {
            <div class="ams-drawer__chip" aria-hidden="true" data-testid="drawer-size-chip">
              @if (win.overshoot()) {
                {{ openPageHint }}
              } @else {
                {{ win.sizeName() }}
                <span dir="ltr">{{ win.size() }} {{ win.mode() === 'phone' ? 'dvh' : 'px' }}</span>
              }
            </div>
          }
          <div class="ams-drawer__head" [class.ams-drawer__head--band]="banded()" [class.ams-drawer__head--line]="oneLine()" [class.ams-drawer__head--step]="steppedIn()" data-testid="drawer-head">
            @if (steppedIn()) {
              <button class="ams-drawer__back" type="button" (click)="back.emit()" aria-label="رجوع" title="رجوع" data-testid="drawer-back">
                <ams-icon name="chevronR" [size]="18" />
              </button>
            }
            @if (banded()) {
              <!-- FRD: the tinted band - chips, the title, one meta line, and the main figure on the far side. -->
              <div class="ams-drawer__titles">
                @if (chips().length && !oneLine()) {
                  <div class="ams-drawer__chips" data-testid="drawer-chips">
                    @for (c of chips(); track $index) {
                      <ams-pill [variant]="c.tone ?? 'neutral'">{{ c.label }}</ams-pill>
                    }
                  </div>
                }
                <h2 [id]="titleId">@if (titleLink(); as link) {<a class="ams-drawer__title-link" [routerLink]="link" data-testid="drawer-title-link">{{ title() }}</a>} @else {{{ title() }}}</h2>
                <ng-container [ngTemplateOutlet]="sub" />
                @if (meta() && !oneLine()) {
                  <p class="ams-drawer__meta" data-testid="drawer-meta">{{ meta() }}</p>
                }
              </div>
              <div class="ams-drawer__figure"><ng-container [ngTemplateOutlet]="figure" /></div>
            } @else {
              <h2 [id]="titleId">{{ title() }}</h2>
            }
            @if (pageLink()) {
              <button class="ams-drawer__open" type="button" (click)="openAsPage()" aria-label="فتح كصفحة" title="فتح كصفحة" data-testid="drawer-page-link">
                <ams-icon name="fullPage" [size]="18" />
              </button>
            }
            <!-- SFW: the close icon is the window's own (no caller ever projected one, so the button used to be blank). -->
            <button class="ams-drawer__close" type="button" (click)="closed.emit()" aria-label="إغلاق" title="إغلاق" data-testid="drawer-close">
              <ams-icon name="x" [size]="18" />
            </button>
          </div>
          @if (win.mode() === 'phone' && !fillsPhone()) {
            <div class="ams-drawer__heights">
              <ams-segmented label="ارتفاع النافذة" [options]="heightOptions" [value]="heightValue()" (valueChange)="onHeightPick($event)" />
            </div>
          }
          <div class="ams-drawer__lead"><ng-container [ngTemplateOutlet]="lead" /></div>

          @if (tabs().length) {
            <!-- The prefix: the page under the window may have tabs of the same names. -->
            <ams-tabs label="أقسام الملف" idPrefix="win-" [tabs]="tabs()" [active]="activeTabId()" (activeChange)="activeTabId.set($event)" />
          }

          <!-- Focusable so the keyboard can scroll a body with no control in it (axe scrollable-region-focusable). -->
          <div class="ams-drawer__body" tabindex="0">
            <ng-container [ngTemplateOutlet]="body" />
          </div>
          <div class="ams-drawer__foot"><ng-container [ngTemplateOutlet]="foot" /></div>
          <!-- SFW: the grip on the inner edge (a sheet's top edge on a phone). Its keys are handled here only.
               DS: last in the DOM, so opening a window puts the focus on its header, not on the edge. -->
          @if (!fillsPhone()) {
          <div
            class="ams-drawer__grip"
            [class.ams-drawer__grip--top]="win.mode() === 'phone'"
            role="separator"
            tabindex="0"
            [attr.aria-orientation]="win.mode() === 'phone' ? 'horizontal' : 'vertical'"
            [attr.aria-label]="win.mode() === 'phone' ? 'تغيير ارتفاع النافذة' : 'تغيير عرض النافذة'"
            [attr.aria-valuemin]="win.min()"
            [attr.aria-valuemax]="win.max()"
            [attr.aria-valuenow]="win.size()"
            [attr.aria-valuetext]="win.sizeName()"
            data-testid="drawer-grip"
            (pointerdown)="onGripDown($event)"
            (pointermove)="onGripMove($event)"
            (pointerup)="onGripUp($event)"
            (pointercancel)="onGripUp($event)"
            (keydown)="onGripKey($event)"
            (dblclick)="win.reset()"
            (click)="onGripClick()"
          >
            @if (win.mode() === 'phone') {
              <span class="ams-drawer__grip-bar" aria-hidden="true"></span>
            }
          </div>
          }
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
  /** D3/D4: the detail page this drawer's record also has (`/employees/:id`, `/kitchen/production/:id`). SFW: «فتح كصفحة»
   * and dragging past the largest size open it (`openAsPage`); without it the window stops at the largest size. */
  readonly pageLink = input<string | null>(null);
  /** SFW: the kind of window, for the remembered size (`ams.win.<sizeKey>`): one value per kind, e.g. `'loan'`. */
  readonly sizeKey = input.required<string>();
  /** SFW: the first size on desktop when nothing is remembered (the loan wizard keeps its 880). */
  readonly initialSize = input<WindowInitialSize>('m');
  /** FRD: the header band's chips (type, status, a third such as «لم تُرحَّل بعد»). With none of `chips`, `meta` or
   * `banded`, the header is the plain title row it always was. */
  readonly chips = input<readonly DrawerChip[]>([]);
  /** FRD: the band's one meta line (number · date · account · creator). */
  readonly meta = input<string | null>(null);
  /** FRD: the band without chips or meta (a caller that projects only `[amsDrawerFigure]`). */
  readonly band = input(false);
  /** NWF (08 header): the title as a link (the need window's family name opens the family). */
  readonly titleLink = input<string | null>(null);
  protected readonly banded = computed(() => this.band() || this.chips().length > 0 || !!this.meta());
  /** On a phone the band is only the title, whole, beside the buttons; no chips and no meta (the caller says what
   * they say in its body), so the first thing seen when it opens is the content. */
  readonly lineOnPhone = input(false);
  protected readonly oneLine = computed(() => this.lineOnPhone() && this.banded() && this.win.mode() === 'phone');
  /** BRD: the first height on a phone is three quarters: a form, so more than one field shows, or a record that needs the room. */
  readonly tallOnPhone = input(false);
  /** A long form takes the whole screen on a phone: one height, so no grip and no heights to pick from. */
  readonly fullOnPhone = input(false);
  protected readonly fillsPhone = computed(() => this.fullOnPhone() && this.win.mode() === 'phone');
  /** As narrow as a phone, on any screen. What stands side by side in it then goes under each other: the shared grids do
   * (`.formgrid`, `src/styles.scss`), and a form of a page asks `:host-context(.ams-drawer--narrow)`. */
  protected readonly narrow = computed(() => this.win.mode() === 'phone' || this.win.size() <= WIN.phoneAt);
  /** BRD: the id of the text that describes the window (a confirmation's sentence). */
  readonly describedBy = input<string | null>(null);
  /** The window shows a step inside its record (an edit, association_docs#175): a «رجوع» arrow leads the header. It, Escape
   * and the backdrop ask `back`; «إغلاق» still leaves the record. */
  readonly steppedIn = input(false);
  /** Whether something typed in it is not saved, and whether it saves, for a press on a push (`typed-work.ts`). Left out: whatever is typed
   * or chosen in it counts. */
  readonly dirty = input<boolean | undefined>(undefined);
  readonly busy = input(false);
  /** A record's window. One that is a form is closed by its save (`ams-dialog` and the others that draw it say so). */
  readonly staysAfterSave = input(true);
  readonly back = output<void>();
  readonly closed = output<void>();

  protected readonly page = inject(AMS_DRAWER_PAGE, { optional: true, skipSelf: true });
  /** The page this drawer is drawn in is on a frame, which keeps the tabs and the buttons in sight. */
  protected readonly frame = this.page ? inject(AMS_PAGE_FRAME, { optional: true, skipSelf: true }) : null;
  protected readonly pageTabs = computed(() => [...this.tabs(), ...(this.page?.extraTabs() ?? [])].map((t) => ({ id: t.id, label: t.label })));
  protected readonly extraActive = computed(() => {
    const id = this.activeTabId();
    return this.page?.extraTabs().some((t) => t.id === id) ? id : null;
  });

  protected readonly titleId = `ams-drawer-title-${++drawerIds}`;
  protected readonly openPageHint = OPEN_PAGE_HINT;
  protected readonly heightOptions: readonly SegmentOption[] = [
    { value: String(WIN.phoneHalf), label: 'نصف' },
    { value: String(WIN.phoneThreeQuarters), label: 'ثلاثة أرباع' },
  ];
  /** SFW: set by `openAsPage` — the window is gone at once (the page replaces the list) and focus is not handed back. */
  protected readonly leaving = signal(false);
  protected readonly win = createWindowSize({
    sizeKey: () => this.sizeKey(),
    initialSize: () => this.initialSize(),
    canOpenPage: () => !!this.pageLink(),
    tallOnPhone: () => this.tallOnPhone(),
  });
  protected readonly heightValue = computed(() => String(this.win.size() >= (WIN.phoneHalf + WIN.phoneThreeQuarters) / 2 ? WIN.phoneThreeQuarters : WIN.phoneHalf));

  private readonly router = inject(Router);
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  private readonly tabStrip = viewChild<TemplateRef<unknown>>('tabStrip');
  private readonly ends = viewChild<TemplateRef<unknown>>('ends');
  private readonly frameLead = viewChild<TemplateRef<unknown>>('frameLead');
  private destroyed = false;
  /** The pointer drag: the panel's fixed outer edge, captured at pointerdown, and whether the pointer moved (a tap on a
   * phone's grip toggles the height). */
  private drag: { readonly outer: number; readonly startX: number; readonly startY: number; moved: boolean } | null = null;
  private suppressClick = false;

  /** WEB-7 (C-3): on the overlay stack while open as an overlay — Escape closes only the topmost overlay. */
  private readonly overlay = useOverlay(() => this.open() && !this.page && !this.leaving(), 'drawer');

  constructor() {
    useTypedWork({ open: () => this.open() && !this.leaving(), dirty: this.dirty, busy: this.busy, staysAfterSave: this.staysAfterSave });
    // CW-6 / C-3: back to the opener row even when the list reloaded (the CDK's own restore covers the rest). SFW: not
    // when the window left for its page.
    useFocusReturn(
      () => this.open() && !this.page && !this.leaving(),
      () => this.leaving(),
    );
    // SFW: the remembered size, each time the window opens.
    effect(() => {
      if (this.open() && !this.page) untracked(() => this.win.load());
    });
    inject(DestroyRef).onDestroy(() => (this.destroyed = true));
    givesFrame(this.frame?.tabs, () => this.tabStrip(), () => this.open() && this.pageTabs().length > 1);
    givesFrame(this.frame?.ends, () => this.ends(), () => this.open());
    givesFrame(this.frame?.lead, () => this.frameLead(), () => this.open());
  }

  /**
   * SFW «فتح كصفحة»: full size is the record's page, never a window. First the list's `?open=` leaves the current history
   * entry (`replaceUrl`), so Back from the page shows the list without the window; then the page opens; then the window
   * closes (if the list is still there) without handing focus back.
   *
   * SFW-FIX-2: never throws. When the page does not open (a guard refused it, a newer navigation won, or it threw), the
   * window still closes, and `leaving` is cleared so the same list can open it again; `?open=` is not restored.
   */
  async openAsPage(): Promise<void> {
    const link = this.pageLink();
    if (!link || this.leaving()) return;
    this.leaving.set(true);
    let opened: boolean;
    try {
      await this.router.navigate([], { queryParams: { open: null }, queryParamsHandling: 'merge', replaceUrl: true });
      opened = await this.router.navigateByUrl(link);
    } catch {
      opened = false;
    }
    if (!this.destroyed) this.closed.emit();
    if (!opened) this.leaving.set(false);
  }

  /** Escape closes an open overlay drawer (the page mode has nothing to close) — only when it is the topmost overlay
   * (a menu, picker or dialog opened inside it closes first). */
  protected onEscape(event: Event): void {
    if (!this.open() || this.page || this.leaving() || !this.overlay.isTop()) return;
    event.preventDefault();
    this.leaveOne();
  }

  protected onScrimClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.leaveOne();
  }

  private leaveOne(): void {
    if (this.steppedIn()) this.back.emit();
    else this.closed.emit();
  }

  protected onGripDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    const panel = this.panel()?.nativeElement;
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    // The window sits at the inline end (the left in RTL): its outer edge is `rect.left` (a sheet's: `rect.bottom`) and
    // stays put while the inner edge moves, so the size is the pointer's distance from it.
    this.drag = { outer: this.win.mode() === 'phone' ? rect.bottom : rect.left, startX: event.clientX, startY: event.clientY, moved: false };
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    this.win.startDrag();
    event.preventDefault();
  }

  protected onGripMove(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag) return;
    if (Math.abs(event.clientX - drag.startX) > 3 || Math.abs(event.clientY - drag.startY) > 3) drag.moved = true;
    if (!drag.moved) return;
    if (this.win.mode() === 'phone') {
      this.win.dragTo(Math.round(((drag.outer - event.clientY) / window.innerHeight) * 100));
    } else {
      this.win.dragTo(Math.round(event.clientX - drag.outer));
    }
  }

  protected onGripUp(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag) return;
    this.drag = null;
    (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
    if (!drag.moved) {
      // A tap: no size change and nothing saved (SFW-FIX-3: a custom width stays); a phone's tap toggles in `onGripClick`.
      this.win.cancelDrag();
      return;
    }
    this.suppressClick = true;
    if (this.win.endDrag() === 'page') void this.openAsPage();
  }

  /** A phone's tap on the grip switches between the two heights. */
  protected onGripClick(): void {
    if (this.suppressClick) {
      this.suppressClick = false;
      return;
    }
    if (this.win.mode() !== 'phone') return;
    this.win.set(this.win.size() >= (WIN.phoneHalf + WIN.phoneThreeQuarters) / 2 ? WIN.phoneHalf : WIN.phoneThreeQuarters);
  }

  /** The separator's keys, on the grip only (never `document`): the window grows towards the page, which is on its
   * right, so ArrowRight widens; on a phone ArrowUp is taller. */
  protected onGripKey(event: KeyboardEvent): void {
    const phone = this.win.mode() === 'phone';
    switch (event.key) {
      case phone ? 'ArrowUp' : 'ArrowRight':
        this.win.step(1);
        break;
      case phone ? 'ArrowDown' : 'ArrowLeft':
        this.win.step(-1);
        break;
      case 'Home':
        this.win.toSmallest();
        break;
      case 'End':
        this.win.toLargest();
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  protected onHeightPick(value: string): void {
    this.win.set(Number(value));
  }
}
