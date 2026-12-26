import { NgTemplateOutlet } from '@angular/common';
import { afterNextRender, Component, computed, DestroyRef, effect, ElementRef, inject, Injector, input, output, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AmsBrandMark } from '@ui/brand-mark/brand-mark';
import { AmsButton } from '@ui/button/button';
import { AmsIcon, IconName } from '@ui/icon/icon';
import { focusIsElsewhere } from '@ui/overlay/focus-return';
import { useOverlay } from '@ui/overlay/overlay-stack';
import { AmsPinButton } from '@ui/pin-button/pin-button';

export interface SidebarPageLink {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  readonly path: string;
  readonly query: Record<string, string> | null;
  readonly badge: number | null;
  /** On a pinned page whose name another pinned page has too: its module's name. */
  readonly module?: string;
}

export interface SidebarGroupLinks {
  /** `data-mod-id`; `null` for the root items. */
  readonly id: string | null;
  readonly label: string;
  readonly icon: IconName;
  /** The work that waits in the module. */
  readonly badge: number | null;
  readonly pages: readonly SidebarPageLink[];
  /** The module's pages the menu does not list (`IaPage.unlisted`): on one of them the module is still the current one. */
  readonly unlisted?: readonly string[];
}

/** The page is one of the module's, listed or not. */
export function holdsPage(group: SidebarGroupLinks, pageId: string | null): boolean {
  return pageId !== null && (group.pages.some((p) => p.id === pageId) || !!group.unlisted?.includes(pageId));
}

/** UIA-S: at most this many pinned pages. */
export const MAX_PINS = 5;
/** The flyout of the pinned pages, beside the modules' own. */
const PINS_FLYOUT = 'pins';

const FLYOUT_OPEN_MS = 120;
const FLYOUT_CLOSE_MS = 200;
const VIEWPORT_GAP = 8;
/** The forced rail (D-5) — the same range as the stylesheet's rail media query; this only decides behaviour. */
const FORCED_RAIL_QUERY = '(max-width: 1199px) and (min-width: 901px)';
const DRAWER_QUERY = '(max-width: 900px)';

/** DS: the sidebar's width limits when its edge is dragged; the default is `--sidebar`. */
export const SIDEBAR_MIN = 200;
export const SIDEBAR_MAX = 360;
export const SIDEBAR_DEFAULT = 256;
const RESIZE_STEP = 16;

/** A stored or dragged width, inside the limits; anything that is not a number gives the default. */
export function clampSidebarWidth(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return SIDEBAR_DEFAULT;
  return Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, value)));
}

/**
 * The one sidebar, on the light teal frame: the drawn logo mark with the name and the collapse button, «الرئيسية» with its
 * badge, «المثبّتة», «الوحدات» and the collapsible module groups (the active one opens on its own), «التقارير» /
 * «الإعدادات» at the root, and the user card with sign-out at the bottom. The current page is white with
 * `aria-current="page"`; while its module's pages are not listed (the rail, or a group closed by hand) the module's button
 * takes the mark, with `aria-current="true"`. Every group's links stay in the DOM (a collapsed group's are `hidden`), so
 * `data-nav-id` lists the user's whole nav, each id on exactly one element.
 *
 * UIA-S (plan §S): `rail` = the user collapsed it (the shell keeps that in `ams.sidebar.collapsed`); between 901 and
 * 1199px the rail is forced. In the rail a module icon opens a flyout (menu-button pattern) listing its pages by name and
 * badge, and a module with waiting work says how much in its name (its mark is a dot); home / reports /
 * settings show a styled tooltip. «المثبّتة» lists up to five pinned pages, and in the rail is one button with a flyout of
 * its own (OP-71); a page is pinned and unpinned beside its link, in the expanded list and in the flyouts. `open` = the < 900px drawer.
 *
 * DS (central design system): expanded, the inner edge is dragged (or moved with the arrow keys) to set the width between
 * `SIDEBAR_MIN` and `SIDEBAR_MAX`; the shell keeps it in `ams.sidebar.width`. The rail and the drawer keep their own widths.
 */
@Component({
  selector: 'app-sidebar',
  imports: [NgTemplateOutlet, RouterLink, AmsBrandMark, AmsButton, AmsIcon, AmsPinButton],
  templateUrl: './app-sidebar.html',
  styleUrl: './app-sidebar.scss',
  host: {
    class: 'app-sidebar',
    '[class.app-sidebar--open]': 'open()',
    '[class.app-sidebar--rail]': 'rail()',
    '[style.width.px]': 'resizable() ? shownWidth() : null',
    '(document:pointerdown)': 'onDocumentPress($event)',
    '(document:click)': 'onDocumentClick($event)',
    '(document:keydown.escape)': 'onEscape()',
  },
})
export class AppSidebar {
  readonly home = input.required<SidebarPageLink>();
  readonly groups = input.required<readonly SidebarGroupLinks[]>();
  readonly activePageId = input<string | null>(null);
  readonly userName = input('');
  readonly userRole = input('');
  readonly open = input(false);
  /** The user's own collapse choice (the 901–1199px rail is forced regardless). */
  readonly rail = input(false);
  /** The pinned pages, of every module (the drawer's `groups` hold one). */
  readonly pinned = input<readonly SidebarPageLink[]>([]);
  /** DS: the expanded width the user chose; `null` = the default. */
  readonly width = input<number | null>(null);
  /** DS: the width after a drag ends or an arrow key moves the edge. */
  readonly widthChanged = output<number>();
  readonly signedOut = output<void>();
  readonly navigated = output<void>();
  readonly collapseToggled = output<void>();
  /** «إغلاق» in the phone drawer's header. */
  readonly closed = output<void>();
  readonly pinToggled = output<string>();

  private readonly injector = inject(Injector);
  private readonly hostEl = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Groups the user opened or closed by hand; the active page's group is open unless closed by hand. */
  private readonly toggled = signal<Record<string, boolean>>({});

  protected readonly modules = computed(() => this.groups().filter((g) => g.id !== null));
  protected readonly roots = computed(() => this.groups().filter((g) => g.id === null).flatMap((g) => g.pages));

  protected readonly activeGroupId = computed(() => {
    const id = this.activePageId();
    return this.modules().find((g) => holdsPage(g, id))?.id ?? null;
  });

  protected readonly initials = computed(() =>
    this.userName()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join(' '),
  );

  // ─── rail ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  private readonly forcedRail = mediaSignal(FORCED_RAIL_QUERY);
  protected readonly drawer = mediaSignal(DRAWER_QUERY);
  /** The icon rail is on screen: the user's choice or the forced range, never in the drawer. */
  protected readonly railActive = computed(() => !this.drawer() && (this.rail() || this.forcedRail()));

  // ─── pins ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  // DS: resize.
  protected readonly minWidth = SIDEBAR_MIN;
  protected readonly maxWidth = SIDEBAR_MAX;
  /** The width while the edge is being dragged; `null` otherwise. */
  private readonly dragWidth = signal<number | null>(null);
  /** Where the drag began, so the edge moves with the pointer instead of jumping to it. */
  private dragFrom = { x: 0, width: SIDEBAR_DEFAULT };
  protected readonly dragging = computed(() => this.dragWidth() !== null);
  /** The edge can be dragged: expanded, on a wide screen. */
  protected readonly resizable = computed(() => !this.drawer() && !this.railActive());
  protected readonly shownWidth = computed(() => this.dragWidth() ?? clampSidebarWidth(this.width()));

  private readonly canPinMore = computed(() => this.pinned().length < MAX_PINS);
  protected readonly pinLimit = `الحد ${MAX_PINS} صفحات`;
  /** «المثبّتة» as the rail shows it: one button with a flyout, like a module. */
  protected readonly pinsGroup = computed<SidebarGroupLinks>(() => ({ id: PINS_FLYOUT, label: 'المثبّتة', icon: 'pin', badge: null, pages: this.pinned() }));

  // ─── flyout ───────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly flyoutGroupId = signal<string | null>(null);
  protected readonly flyoutTop = signal(0);
  protected readonly flyoutGroup = computed(() => [this.pinsGroup(), ...this.modules()].find((g) => g.id === this.flyoutGroupId()) ?? null);
  private readonly flyout = viewChild<ElementRef<HTMLElement>>('flyout');
  private readonly homeLink = viewChild<ElementRef<HTMLElement>>('homeLink');
  private trigger: HTMLElement | null = null;
  /** Escape and a press outside give focus back to the module button; that focus must not open the menu again. */
  private returningFocus = false;
  /** The pointer went down outside the open flyout: its click closes it and gives focus back, not the focus loss before. */
  private pressedOutside = false;
  private openTimer: ReturnType<typeof setTimeout> | null = null;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly overlay = useOverlay(() => this.flyoutGroupId() !== null, 'sidebar-flyout');

  // ─── tooltip (rail home / root items) ─────────────────────────────────────────────────────────────────────────────
  protected readonly tooltip = signal<{ readonly label: string; readonly top: number } | null>(null);

  constructor() {
    // Navigating into another module re-opens it (a hand-closed state belongs to the page it was closed on).
    effect(() => {
      const active = this.activeGroupId();
      if (active) this.toggled.update((t) => ({ ...t, [active]: true }));
    });
    // A navigation, or leaving the rail, closes the flyout and the tooltip.
    effect(() => {
      this.activePageId();
      if (!this.railActive()) this.tooltip.set(null);
      untracked(() => this.closeFlyout(false));
    });
    // «المثبّتة» has nothing left to list: its flyout closes, and its rail button is gone, so the focus goes to «الرئيسية».
    effect(() => {
      if (this.flyoutGroupId() !== PINS_FLYOUT || this.pinned().length > 0) return;
      untracked(() => {
        const held = !!this.flyout()?.nativeElement.contains(document.activeElement);
        this.closeFlyout(false);
        if (held) this.homeLink()?.nativeElement.focus({ preventScroll: true });
      });
    });
    inject(DestroyRef).onDestroy(() => this.clearTimers());
  }

  protected isOpen(id: string): boolean {
    return this.toggled()[id] ?? false;
  }

  /** The current page's module, while that page is not listed: the button is what says where the person is. */
  protected marksCurrent(id: string): boolean {
    if (this.activeGroupId() !== id) return false;
    return this.railActive() || !this.isOpen(id) || !this.modules().some((g) => g.pages.some((p) => p.id === this.activePageId()));
  }

  protected toggle(id: string): void {
    this.toggled.update((t) => ({ ...t, [id]: !this.isOpen(id) }));
  }

  protected isPinned(id: string): boolean {
    return this.pinned().some((p) => p.id === id);
  }

  protected pageName(page: SidebarPageLink): string {
    return page.module ? `${page.label} · ${page.module}` : page.label;
  }

  /** A page can be pinned until the list is full, and unpinned always. */
  protected canPin(id: string): boolean {
    return this.isPinned(id) || this.canPinMore();
  }

  protected onPin(id: string): void {
    // Unpinning inside «المثبّتة» takes the pressed button away: the focus moves to the next page's first.
    if (this.flyoutGroupId() === PINS_FLYOUT) {
      const at = this.pinned().findIndex((p) => p.id === id);
      const buttons = this.flyout()?.nativeElement.querySelectorAll<HTMLElement>('ams-pin-button button');
      (buttons?.[at + 1] ?? buttons?.[at - 1])?.focus();
    }
    this.pinToggled.emit(id);
  }

  // ─── module button ────────────────────────────────────────────────────────────────────────────────────────────────
  protected onModuleClick(group: SidebarGroupLinks, event: MouseEvent): void {
    if (!this.railActive()) {
      this.toggle(group.id!);
      return;
    }
    this.openFlyout(group.id!, event.currentTarget as HTMLElement);
  }

  protected onModuleKeydown(group: SidebarGroupLinks, event: KeyboardEvent): void {
    if (!this.railActive()) return;
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      this.openFlyout(group.id!, event.currentTarget as HTMLElement);
      const last = event.key === 'ArrowUp';
      afterNextRender(() => this.focusItem(last ? -1 : 0), { injector: this.injector });
    }
  }

  protected onModuleFocus(group: SidebarGroupLinks, event: FocusEvent): void {
    if (this.returningFocus) {
      this.returningFocus = false;
      return;
    }
    if (this.railActive()) this.openFlyout(group.id!, event.currentTarget as HTMLElement);
  }

  protected onModulePointerEnter(group: SidebarGroupLinks, event: PointerEvent): void {
    if (!this.railActive()) return;
    this.cancelClose();
    const target = event.currentTarget as HTMLElement;
    if (this.openTimer) clearTimeout(this.openTimer);
    this.openTimer = setTimeout(() => {
      this.openTimer = null;
      this.openFlyout(group.id!, target);
    }, FLYOUT_OPEN_MS);
  }

  protected onPointerLeave(event: PointerEvent): void {
    if (this.openTimer) clearTimeout(this.openTimer);
    this.openTimer = null;
    // A finger "leaves" each time it is lifted: on touch a press outside closes the flyout.
    if (this.flyoutGroupId() && event.pointerType !== 'touch') this.scheduleClose();
  }

  protected onFlyoutPointerEnter(): void {
    this.cancelClose();
  }

  /** Focus leaving both the trigger and the panel closes the flyout. */
  protected onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (next && (this.flyout()?.nativeElement.contains(next) || this.trigger?.contains(next))) return;
    if (!next && this.pressedOutside) return;
    this.closeFlyout(false);
  }

  protected onFlyoutKeydown(event: KeyboardEvent): void {
    const items = this.items();
    // On a page's link or on its pin button, both in the page's row.
    const at = items.findIndex((item) => item.parentElement?.contains(document.activeElement));
    const move: Record<string, number> = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 };
    if (!(event.key in move)) return;
    event.preventDefault();
    const next = move[event.key];
    this.focusItem(next < 0 ? items.length - 1 : next >= items.length ? 0 : next);
  }

  protected onFlyoutNavigate(): void {
    this.closeFlyout(false);
    this.navigated.emit();
  }

  protected onDocumentPress(event: Event): void {
    this.pressedOutside = this.isOutside(event);
  }

  protected onDocumentClick(event: Event): void {
    this.pressedOutside = false;
    if (this.isOutside(event)) this.closeFlyout(!focusIsElsewhere(this.flyout()?.nativeElement, this.trigger));
  }

  private isOutside(event: Event): boolean {
    const target = event.target as Node | null;
    return !!this.flyoutGroupId() && !(target && (this.flyout()?.nativeElement.contains(target) || this.trigger?.contains(target)));
  }

  protected onEscape(): void {
    if (!this.flyoutGroupId() || !this.overlay.isTop()) return;
    this.closeFlyout(true);
  }

  // ─── tooltip ──────────────────────────────────────────────────────────────────────────────────────────────────────
  // DS: resize.
  protected onResizeStart(event: PointerEvent): void {
    if (event.button !== 0) return;
    event.preventDefault();
    const edge = event.currentTarget as HTMLElement;
    if (typeof edge.setPointerCapture === 'function') edge.setPointerCapture(event.pointerId);
    this.dragFrom = { x: event.clientX, width: this.shownWidth() };
    this.dragWidth.set(this.dragFrom.width);
  }

  protected onResizeMove(event: PointerEvent): void {
    if (this.dragWidth() === null) return;
    // The sidebar sits at the inline start: its inner edge is the left one in RTL, the right one in LTR.
    const moved = event.clientX - this.dragFrom.x;
    this.dragWidth.set(clampSidebarWidth(this.dragFrom.width + (this.isRtl() ? -moved : moved)));
  }

  protected onResizeEnd(): void {
    const width = this.dragWidth();
    if (width === null) return;
    this.dragWidth.set(null);
    if (width !== clampSidebarWidth(this.width())) this.widthChanged.emit(width);
  }

  protected onResizeKey(event: KeyboardEvent): void {
    const rtl = this.isRtl();
    const now = this.shownWidth();
    const next: Record<string, number> = {
      [rtl ? 'ArrowLeft' : 'ArrowRight']: now + RESIZE_STEP,
      [rtl ? 'ArrowRight' : 'ArrowLeft']: now - RESIZE_STEP,
      Home: SIDEBAR_MIN,
      End: SIDEBAR_MAX,
    };
    if (!(event.key in next)) return;
    event.preventDefault();
    const width = clampSidebarWidth(next[event.key]);
    if (width !== now) this.widthChanged.emit(width);
  }

  private isRtl(): boolean {
    return getComputedStyle(this.hostEl.nativeElement).direction === 'rtl';
  }

  protected showTooltip(label: string, event: Event): void {
    if (!this.railActive()) return;
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.tooltip.set({ label, top: rect.top + rect.height / 2 });
  }

  protected hideTooltip(): void {
    this.tooltip.set(null);
  }

  // ─── flyout mechanics ─────────────────────────────────────────────────────────────────────────────────────────────
  private openFlyout(groupId: string, trigger: HTMLElement): void {
    this.cancelClose();
    this.tooltip.set(null);
    this.trigger = trigger;
    this.flyoutTop.set(trigger.getBoundingClientRect().top);
    this.flyoutGroupId.set(groupId);
    afterNextRender(() => this.clampFlyout(), { injector: this.injector });
  }

  /** Keeps the whole panel inside the viewport (the last module's flyout opens upward when it must). */
  private clampFlyout(): void {
    const panel = this.flyout()?.nativeElement;
    if (!panel) return;
    const height = panel.getBoundingClientRect().height;
    const max = Math.max(VIEWPORT_GAP, window.innerHeight - height - VIEWPORT_GAP);
    this.flyoutTop.set(Math.min(Math.max(VIEWPORT_GAP, this.flyoutTop()), max));
  }

  protected closeFlyout(returnFocus: boolean): void {
    this.clearTimers();
    if (!this.flyoutGroupId()) return;
    this.flyoutGroupId.set(null);
    if (returnFocus && this.trigger) {
      this.returningFocus = true;
      this.trigger.focus({ preventScroll: true });
      this.returningFocus = false;
    }
    this.trigger = null;
  }

  private scheduleClose(): void {
    this.cancelClose();
    this.closeTimer = setTimeout(() => {
      this.closeTimer = null;
      this.closeFlyout(false);
    }, FLYOUT_CLOSE_MS);
  }

  private cancelClose(): void {
    if (this.closeTimer) clearTimeout(this.closeTimer);
    this.closeTimer = null;
  }

  private clearTimers(): void {
    if (this.openTimer) clearTimeout(this.openTimer);
    this.openTimer = null;
    this.cancelClose();
  }

  private items(): HTMLElement[] {
    return [...(this.flyout()?.nativeElement.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
  }

  private focusItem(index: number): void {
    const items = this.items();
    (index < 0 ? items.at(-1) : items[index])?.focus();
  }
}

/** A media query's current match as a signal (false where `matchMedia` is missing, e.g. in tests). */
export function mediaSignal(query: string) {
  const mql = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query) : null;
  const value = signal(mql?.matches ?? false);
  if (mql) {
    const listener = (e: MediaQueryListEvent) => value.set(e.matches);
    mql.addEventListener('change', listener);
    inject(DestroyRef).onDestroy(() => mql.removeEventListener('change', listener));
  }
  return value.asReadonly();
}
