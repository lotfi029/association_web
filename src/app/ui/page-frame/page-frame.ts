import { NgTemplateOutlet } from '@angular/common';
import { afterEveryRender, afterNextRender, Component, computed, DestroyRef, effect, ElementRef, forwardRef, inject, InjectionToken, Injector, input, signal, type Signal, type TemplateRef, untracked, viewChild, type WritableSignal } from '@angular/core';
import { leftUnderRows } from '@ui/fit-rows/whole-rows';
import { mediaSignal, NARROW_QUERY, PHONE_QUERY } from '@util/media';

/** The least height the content may have. With less (a text enlarged to 200 %, a window lower than any screen of the spec) the figures
 * move into it; with still less, the whole frame scrolls as one. */
const LEAST = 120;
/** What must be there beyond it to go back, so a window right at the limit does not go to and fro. */
const TO_RETURN = 24;
/** The main button's place in every part that has one; up to 900px wide it is fixed above the bottom bar. */
const MAIN = '.ams-main';
/** The part inside the content that scrolls, when it is not the content itself (a list's rows, a record's open tab). */
const SCROLLS = '.ams-frame-scroll';

/** What the page around a framed screen has to show in the frame's top: a hub draws its title and tabs, the screen the rest. */
export interface PageAround {
  readonly title: Signal<TemplateRef<unknown> | undefined>;
  /** What stands at the end of the title's row, beside the screen's own title. */
  readonly aside: Signal<TemplateRef<unknown> | undefined>;
  readonly tabs: Signal<TemplateRef<unknown> | undefined>;
  /** The id of the panel its tabs open. */
  readonly panelId: Signal<string | null>;
  /** The page's menu of what it can create. It gets whether it stands in the main button's place: only where the screen has no main
   * button of its own, so there is one of them. */
  readonly menu: Signal<TemplateRef<{ $implicit: boolean }> | undefined>;
  /** A list of the page's sections, beside the content. It gets whether it must fold into one button: the frame has no room for all
   * of it, and a list that scrolls beside the content would be a second scrolling area. */
  readonly side: Signal<TemplateRef<{ $implicit: boolean }> | undefined>;
  /** How many frames its screen has. With one the frame shows these parts, so the page around does not. */
  readonly frames: WritableSignal<number>;
}
/** `null` in a window (`ams-drawer`, `ams-dialog`): what is in it is not the page's. */
export const AMS_PAGE_AROUND = new InjectionToken<PageAround | null>('AMS_PAGE_AROUND');

/** What a part inside the frame may give it, so that it stays while the part scrolls: a list its buttons, a record's inline drawer its
 * tabs and its buttons. A part takes back what it gave (`null`) when it goes. */
export interface PageFrameHost {
  /** The page around shows the title. */
  readonly named: Signal<boolean>;
  /** A record's whole top (`ams-record-top`). */
  readonly top: WritableSignal<TemplateRef<unknown> | null>;
  /** What stands at the end of the title's row; its main button's place has the class `ams-main`. */
  readonly ends: WritableSignal<TemplateRef<unknown> | null>;
  readonly tabs: WritableSignal<TemplateRef<unknown> | null>;
  /** What a record asks for now, above its tabs. It moves with the content where the figures do. */
  readonly lead: WritableSignal<TemplateRef<unknown> | null>;
  /** What the page around shows at the end of the title's row, for a list that shows the title itself. */
  readonly aside: Signal<TemplateRef<unknown> | undefined>;
  /** A list that shows the title itself puts `aside` in its row. */
  readonly asideTaken: WritableSignal<boolean>;
}
export const AMS_PAGE_FRAME = new InjectionToken<PageFrameHost | null>('AMS_PAGE_FRAME');

type Slot = WritableSignal<TemplateRef<unknown> | null>;
/** What each slot was given and not yet taken back. The first one has the place, and the next gets it when that one goes. */
const given = new WeakMap<Slot, readonly { readonly by: symbol; readonly part: TemplateRef<unknown> }[]>();

/** Gives the frame `part` while `when` says so. For an injection context. */
export function givesFrame(slot: Slot | undefined, part: () => TemplateRef<unknown> | undefined, when: () => boolean): void {
  if (!slot) return;
  const by = Symbol('giver');
  const give = (next: TemplateRef<unknown> | null): void => {
    const others = (given.get(slot) ?? []).filter((g) => g.by !== by);
    const all = next ? [...others, { by, part: next }] : others;
    given.set(slot, all);
    slot.set(all[0]?.part ?? null);
  };
  effect(() => give(when() ? (part() ?? null) : null));
  inject(DestroyRef).onDestroy(() => give(null));
}

export interface FrameLayout {
  /** The figures move with the content. */
  readonly figuresMove: boolean;
  /** The frame scrolls as one. */
  readonly tight: boolean;
}
/** How a frame lies with `room` px for the content and the figures, where the figures take `figures` of it; `was` = how it lies now.
 * A phone cannot show a whole overview at once: there the figures always move with the content. */
export function frameLayout(room: number, figures: number, phone: boolean, was: FrameLayout): FrameLayout {
  const figuresMove = phone || room - figures < LEAST + (was.figuresMove ? TO_RETURN : 0);
  return { figuresMove, tight: room - (figuresMove ? 0 : figures) < LEAST + (was.tight ? TO_RETURN : 0) };
}

/**
 * association_docs#252: the one owner of the window's height. A page inside it is exactly as tall and as wide as the window and
 * never scrolls: a fixed top, one area for the content, a fixed bottom. The layout is in `styles/_frame.scss`, where the app
 * shell also takes the window's height as soon as the page on screen has a frame; a page without one scrolls as a whole.
 *
 * Slots: `[frameTitle]` the title, `[frameActions]` other buttons and `[frameMain]` the main one at the end of its row,
 * `[frameFigures]`, `[frameTabs]`, `[frameFind]` the search and filters, the default slot the content, `[framePager]` the pager, or what else
 * stays under the content. A part
 * that has its own title row (`ams-record-top`) goes in `[frameTitle]`; `ams-list-frame`, which has all of these, is the content.
 * A list under the title of the page around it, a record's top, an inline drawer and a report give the frame what must stay by
 * themselves (`PageFrameHost`), so a page that is made of one of them only puts the frame around it.
 *
 * - The content scrolls, or the one part inside it with the class `ams-frame-scroll`. Never both.
 * - A home gives `sectionRows`, the most rows a section shows, and marks each section's list with `frameRows`. When they do not
 *   fit it shows fewer, down to one, and only then does the content scroll.
 * - On a phone the figures and every row of a section move with the content. On any other screen the figures stay.
 * - Up to 900px wide the main button is fixed above the bottom bar.
 * - An open keyboard shortens the content, and the field in use is brought into sight.
 * - Text so large that no content is left in sight: the frame scrolls as one, and everything can be reached.
 */
@Component({
  selector: 'ams-page-frame',
  imports: [NgTemplateOutlet],
  template: `
    <ng-template #figures><div class="ams-frame__figures"><ng-content select="[frameFigures]" />@if (lead(); as part) {<ng-container [ngTemplateOutlet]="part" />}</div></ng-template>

    <div class="ams-frame__top">
      <div class="ams-frame__title">
        @if (around?.title(); as title) {
          <div class="ams-frame__around"><ng-container [ngTemplateOutlet]="title" /></div>
        }
        <div class="ams-frame__own" [class.sr-only]="around?.title()"><ng-content select="[frameTitle]" /></div>
        @if (top(); as record) {
          <div class="ams-frame__own"><ng-container [ngTemplateOutlet]="record" /></div>
        }
        @if (!asideTaken() && aside(); as part) {
          <ng-container [ngTemplateOutlet]="part" />
        }
        @if (around?.menu(); as menu) {
          <div class="ams-frame__menu" [class.ams-main]="!ownMain()"><ng-container [ngTemplateOutlet]="menu" [ngTemplateOutletContext]="{ $implicit: !ownMain() }" /></div>
        }
        <div class="ams-frame__actions"><ng-content select="[frameActions]" /></div>
        @if (ends(); as ends) {
          <ng-container [ngTemplateOutlet]="ends" />
        }
        <div class="ams-frame__main ams-main"><ng-content select="[frameMain]" /></div>
      </div>
      @if (!figuresMove()) {
        <ng-container [ngTemplateOutlet]="figures" />
      }
      @if (around?.tabs(); as tabs) {
        <div><ng-container [ngTemplateOutlet]="tabs" /></div>
      }
      @if (tabs(); as own) {
        <div><ng-container [ngTemplateOutlet]="own" /></div>
      }
      <ng-content select="[frameTabs]" />
      <ng-content select="[frameFind]" />
    </div>
    @if (around?.side(); as side) {
      <div class="ams-frame__side"><ng-container [ngTemplateOutlet]="side" [ngTemplateOutletContext]="{ $implicit: folded() }" /></div>
    }
    <div #body class="ams-frame__body" [attr.tabindex]="bodyMoves() ? 0 : null" [attr.role]="around?.panelId() ? 'tabpanel' : null" [attr.id]="around?.panelId() ?? null">
      <div #content class="ams-frame__content">
        @if (figuresMove()) {
          <ng-container [ngTemplateOutlet]="figures" />
        }
        <ng-content />
      </div>
    </div>
    <div class="ams-frame__foot"><ng-content select="[framePager]" /></div>
  `,
  host: {
    class: 'ams-frame',
    '[class.ams-frame--tight]': 'tight()',
    '[class.ams-frame--named]': 'named()',
    '[class.ams-frame--sided]': '!!around?.side() && !folded()',
    '[style.--frame-under.px]': 'under()',
  },
  providers: [{ provide: AMS_PAGE_FRAME, useExisting: forwardRef(() => AmsPageFrame) }],
})
export class AmsPageFrame implements PageFrameHost {
  /** A home: the most rows each `frameRows` list shows. `null` = all of them, and the content scrolls. */
  readonly sectionRows = input<number | null>(null);
  /** A home: how many rows each `frameRows` list may show now. A section with more says «عرض الكل». */
  readonly shownRows = signal<number | null>(null);

  protected readonly around = inject(AMS_PAGE_AROUND, { optional: true });
  readonly named = computed(() => !!this.around?.title());
  readonly top = signal<TemplateRef<unknown> | null>(null);
  readonly ends = signal<TemplateRef<unknown> | null>(null);
  readonly tabs = signal<TemplateRef<unknown> | null>(null);
  readonly lead = signal<TemplateRef<unknown> | null>(null);
  readonly aside = computed(() => this.around?.aside());
  readonly asideTaken = signal(false);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  private readonly body = viewChild.required<ElementRef<HTMLElement>>('body');
  /** The content itself scrolls: it takes the keyboard's focus then, so a page with nothing to press can still be read to its end. */
  protected readonly bodyMoves = signal(false);
  /** Measure again now (a test, or a host that changed what the frame cannot see). */
  again(): void {
    this.measure(null);
  }
  private readonly content = viewChild.required<ElementRef<HTMLElement>>('content');
  private readonly narrow = mediaSignal(NARROW_QUERY);
  private readonly phone = mediaSignal(PHONE_QUERY);

  private readonly short = signal(false);
  protected readonly figuresMove = computed(() => this.phone() || this.short());
  protected readonly tight = signal(false);
  /** The height at the frame's end that the fixed main button or the keyboard covers. */
  protected readonly under = signal(0);
  /** The screen shows a main button of its own, whoever gave it: the page's menu then steps back. */
  protected readonly ownMain = signal(false);
  /** The side list is one button: narrow, or not enough room for the whole list. */
  protected readonly folded = signal(false);
  /** The height the whole side list needs, from the last time it was not folded. */
  private sideHeight = 0;
  /** Measures again at the next frame, once the frame is on screen. */
  private measureSoon: (() => void) | null = null;
  /** Which of the main button's places have one now. */
  private mains = '';

  constructor() {
    this.around?.frames.update((n) => n + 1);
    const destroyed = inject(DestroyRef);
    destroyed.onDestroy(() => this.around?.frames.update((n) => n - 1));
    if (this.around) {
      afterEveryRender({ read: () => this.ownMain.set([...this.host.querySelectorAll(`${MAIN}:not(.ams-frame__menu)`)].some((e) => e.childElementCount > 0)) });
    }
    // A main button that comes late (what it is for was still being read) is fixed at once: it takes no room, so nothing that is watched
    // changes its size, and the end of the content would stay under it.
    afterEveryRender({
      read: () => {
        const now = [...this.host.querySelectorAll(MAIN)].map((e) => e.childElementCount > 0).join();
        if (now === this.mains) return;
        this.mains = now;
        this.measureSoon?.();
      },
    });
    effect(() => {
      this.sectionRows();
      afterNextRender({ read: () => this.fitSections(this.area()) }, { injector: this.injector });
    });
    afterNextRender(() => {
      let next = 0;
      const again = (): void => {
        cancelAnimationFrame(next);
        next = requestAnimationFrame(() => this.measure(observer));
      };
      this.measureSoon = again;
      const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(again);
      for (const e of [this.host, ...this.host.children, this.content().nativeElement]) observer?.observe(e);
      window.visualViewport?.addEventListener('resize', again);
      window.visualViewport?.addEventListener('scroll', again);
      destroyed.onDestroy(() => {
        this.measureSoon = null;
        cancelAnimationFrame(next);
        observer?.disconnect();
        window.visualViewport?.removeEventListener('resize', again);
        window.visualViewport?.removeEventListener('scroll', again);
      });
      this.measure(observer);
    });
  }

  private measure(observer: ResizeObserver | null): void {
    const { host } = this;
    // Scrolling as one, it reaches into the page's padding (negative margins): the room it is given is the same either way.
    const around = getComputedStyle(host);
    const all = host.getBoundingClientRect();
    const top = all.top - (parseFloat(around.marginTop) || 0);
    const bottom = all.bottom + (parseFloat(around.marginBottom) || 0);
    const box = { top, bottom, height: bottom - top };
    if (!all.height) return;

    const main = [...host.querySelectorAll<HTMLElement>(MAIN)].find((e) => getComputedStyle(e).position === 'fixed');
    if (main) observer?.observe(main); // its height changes with a refusal or a question
    const keyboard = coveredByKeyboard(box.bottom);
    const opened = keyboard > 0 && keyboard !== this.under();
    const under = Math.max(0, Math.round(box.bottom - (main?.getBoundingClientRect().top ?? box.bottom)), keyboard);
    this.under.set(under);

    // What stays is everything from the first part to the last one but the part that scrolls, whichever way they lie now.
    const parts = [...host.children].filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect());
    const scrolls = this.area();
    observer?.observe(scrolls); // it alone gives way when a pager comes under it
    const figures = host.querySelector<HTMLElement>('.ams-frame__figures')?.offsetHeight ?? 0;
    const fixed = parts[parts.length - 1].bottom - parts[0].top - scrolls.offsetHeight - leftUnderRows(scrolls) - (this.figuresMove() ? 0 : figures);
    const layout = frameLayout(box.height - under - fixed, figures, this.phone(), { figuresMove: this.figuresMove(), tight: this.tight() });
    this.short.set(layout.figuresMove);
    this.tight.set(layout.tight);

    const side = host.querySelector<HTMLElement>('.ams-frame__side');
    if (side) {
      if (!this.folded()) this.sideHeight = side.offsetHeight;
      const top = host.querySelector<HTMLElement>('.ams-frame__top')?.getBoundingClientRect().bottom ?? box.top;
      this.folded.set(this.narrow() || layout.tight || this.sideHeight > box.bottom - under - top);
    }

    this.fitSections(scrolls);
    const own = this.body().nativeElement;
    this.bodyMoves.set(scrolls === own && own.scrollHeight > own.clientHeight + 1);
    if (opened) afterNextRender({ write: () => this.showField() }, { injector: this.injector });
  }

  /** What scrolls: the part that says so, else the content. */
  private area(): HTMLElement {
    return this.host.querySelector<HTMLElement>(SCROLLS) ?? this.body().nativeElement;
  }

  /** Fewer rows in each section until the content fits, down to one. Where the content moves anyway, all of them. */
  private fitSections(area: HTMLElement): void {
    const show = (rows: number | null): void => {
      if (rows === null) delete this.host.dataset['rows'];
      else this.host.dataset['rows'] = String(rows);
      this.host.style.setProperty('--frame-rows', rows === null ? null : String(rows));
    };
    let rows = untracked(this.sectionRows);
    show(rows);
    const moves = this.phone() || this.tight();
    while (rows !== null && !moves && rows > 1 && area.scrollHeight > area.clientHeight + 1) show(--rows);
    this.shownRows.set(rows);
  }

  /** The keyboard has opened: the field in use, brought above it. */
  private showField(): void {
    const field = document.activeElement;
    if (field && field !== this.host && this.host.contains(field)) field.scrollIntoView({ block: 'nearest' });
  }
}

/** How much of what ends at `bottom` a phone's keyboard covers. A page zoomed in with two fingers is not a keyboard. */
function coveredByKeyboard(bottom: number): number {
  const seen = window.visualViewport;
  if (!seen || Math.abs(seen.scale - 1) > 0.01) return 0;
  return Math.max(0, Math.round(Math.min(bottom, window.innerHeight) - seen.offsetTop - seen.height));
}
