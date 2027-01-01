import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, DestroyRef, effect, forwardRef, inject, input, output, signal, type TemplateRef, viewChild } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsFitRows } from '@ui/fit-rows/fit-rows';
import { AmsWholeRows } from '@ui/fit-rows/whole-rows';
import { AmsIcon } from '@ui/icon/icon';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AMS_PAGE_FRAME, givesFrame } from '@ui/page-frame/page-frame';
import { AMS_LIST_ROWS, type ListRows, type ListTable } from '@ui/table/list-rows';
import { inputValue } from '@util/dom';
import { LOW_QUERY, mediaSignal, NARROW_QUERY, PHONE_QUERY } from '@util/media';

/** The rows of `styles/_list.scss`: a row, a card with the space under it, and the column titles. */
const ROW = 76;
const ROW_CARD = 116;
const TITLES = 44;
/** The height of `ams-pager` under them. */
const PAGER = { wide: 57, low: 49, narrow: 65, phone: 109 };

/** One ready list: a button with its count (`null` = not known yet, shown as «—»). */
export interface ReadyList<TKey extends string = string> {
  readonly key: TKey;
  readonly label: string;
  readonly count: number | null;
  readonly on: boolean;
}

/**
 * DS (association_docs#60): the one list layout. The page's title and actions, one search with «تصفية» beside it, the ready
 * lists, then one card with the rows and the pager. The frame also shows the one look for loading, failure (always with
 * «إعادة المحاولة») and an empty list. Every part is optional except the title; the page keeps its data, rows and windows.
 *
 * Slots: `[listSummary]` one line under the title, `[listFigures]` the page's figures above the search (on a phone they
 * move with the rows, over them or with `figuresLast` under them), `[listCreate]` the one create button (fixed at the bottom on a phone),
 * `[listActions]` other buttons, `[listChosen]` the chosen filters, the default slot the rows (`styles/_list.scss`),
 * `[listPager]` the pager, or what else stays under the rows.
 * A page whose rows are in groups sets `ownCards`: it brings a card for each group, and the frame only spaces them. While it has
 * no rows to show (loading, failed, empty) the frame still says so in its one card.
 *
 * On a page frame (`ams-page-frame` around it) only the rows scroll, or the cards. To show the rows that fit, a page binds
 * `(fitRows)="paging.fitTo($event)"` to a `PagingQuery` made with `fit: true`, and gives its pager `fitSize` and `fitting`.
 */
@Component({
  selector: 'ams-list-frame',
  imports: [AmsButton, AmsCard, AmsFitRows, AmsIcon, AmsLoadError, AmsLoading, AmsWholeRows, NgTemplateOutlet],
  template: `
    <ng-template #ends>
      <div class="ams-list__actions">
        <ng-content select="[listActions]" />
        <div class="ams-list__create ams-main"><ng-content select="[listCreate]" /></div>
      </div>
    </ng-template>
    <header class="ams-list__head">
      <div>
        <h1>{{ heading() }}</h1>
        <div class="ams-list__summary"><ng-content select="[listSummary]" /></div>
      </div>
      @if (!underTitle()) {
        @if (frame?.aside(); as aside) {
          <span class="ams-list__aside"><ng-container [ngTemplateOutlet]="aside" /></span>
        }
        <ng-container [ngTemplateOutlet]="ends" />
      }
    </header>

    <ng-template #figures><ng-content select="[listFigures]" /></ng-template>
    @if (!figuresMove()) {
      <ng-container [ngTemplateOutlet]="figures" />
    }

    @if (searchLabel() || hasFilters()) {
      <div class="ams-list__find">
        @if (searchLabel(); as label) {
          <div class="ams-list__search">
            <ams-icon name="search" [size]="20" />
            <input
              type="search"
              [attr.aria-label]="label"
              [placeholder]="searchPlaceholder()"
              [attr.maxlength]="searchMax()"
              [value]="search()"
              (input)="searchTyped.emit(inputValue($event))"
              [attr.data-testid]="testId() + '-search'"
            />
          </div>
        }
        @if (hasFilters()) {
          <button type="button" class="ams-list__filter" [class.is-on]="filtersChosen() > 0" (click)="filtersOpened.emit()" data-testid="filters-open">
            <ams-icon name="sliders" [size]="18" />
            <span class="ams-list__filter-text">تصفية</span>
            @if (filtersChosen() > 0) {
              <span class="ams-list__n" dir="ltr">{{ filtersChosen() }}</span>
            }
          </button>
        }
      </div>
    }

    @if (lists().length) {
      <div class="ams-list__ready" [class.ams-list__ready--wrap]="listsWrap()" role="group" [attr.aria-label]="listsLabel()">
        @for (l of lists(); track l.key) {
          <button type="button" class="ams-list__pick" [class.is-on]="l.on" [attr.aria-pressed]="l.on" (click)="listPicked.emit(l.key)" [attr.data-testid]="'ready-' + l.key">
            {{ l.label }} <span class="ams-list__n" dir="ltr">{{ l.count ?? '—' }}</span>
          </button>
        }
      </div>
    }
    <ng-content select="[listChosen]" />

    <!-- The slots are written once here: a slot may be in the template only one time. -->
    <ng-template #rows><ng-content /></ng-template>
    <ng-template #pager><ng-content select="[listPager]" /></ng-template>

    @if (ownCards() && state() === 'rows') {
      <div class="ams-list__cards ams-frame-scroll ams-frame-scroll--open" amsWholeRows [attr.aria-busy]="loading()">
        @if (figuresMove() && !figuresLast()) {
          <ng-container [ngTemplateOutlet]="figures" />
        }
        <ng-container [ngTemplateOutlet]="rows" />
        @if (figuresMove() && figuresLast()) {
          <ng-container [ngTemplateOutlet]="figures" />
        }
      </div>
    } @else {
      <ams-card class="ams-list__card" [flush]="true">
        <div class="ams-list__rows ams-frame-scroll" amsWholeRows amsFitRows [rowHeight]="oneRow()" [reserve]="notRows()" (fitRows)="onFit($event)" [attr.aria-busy]="loading()">
          @if (figuresMove() && !figuresLast()) {
            <div class="ams-list__rolls"><ng-container [ngTemplateOutlet]="figures" /></div>
          }
          @switch (state()) {
            @case ('loading') {
              <ams-loading [rows]="fitted()" [rowHeight]="oneRow()" [head]="titles()" />
            }
            @case ('failed') {
              <ams-load-error [message]="errorMessage()" (retried)="retried.emit()" [attr.data-testid]="testId() + '-error'" />
            }
            @case ('empty') {
              <div class="ams-list__none" [attr.data-testid]="testId() + '-none'">
                <strong>{{ emptyTitle() }}</strong>
                @if (emptyHint()) {
                  <p>{{ emptyHint() }}</p>
                }
                @if (canShowAll()) {
                  <ams-button (click)="allShown.emit()" [attr.data-testid]="testId() + '-show-all'">عرض الكل</ams-button>
                }
              </div>
            }
            @default {
              <ng-container [ngTemplateOutlet]="rows" />
            }
          }
          @if (figuresMove() && figuresLast()) {
            <div class="ams-list__rolls ams-list__rolls--last"><ng-container [ngTemplateOutlet]="figures" /></div>
          }
        </div>
        @if (!ownCards()) {
          <ng-container [ngTemplateOutlet]="pager" />
          @if (state() === 'rows' && tablePager(); as own) {
            <ng-container [ngTemplateOutlet]="own" />
          }
        }
      </ams-card>
    }
    @if (ownCards()) {
      <ng-container [ngTemplateOutlet]="pager" />
    }
  `,
  styleUrl: './list-frame.scss',
  host: { style: 'display: block' },
  providers: [{ provide: AMS_LIST_ROWS, useExisting: forwardRef(() => AmsListFrame) }],
})
export class AmsListFrame<TKey extends string = string> implements ListRows {
  readonly heading = input.required<string>();
  /** The prefix of the test ids: `<testId>-search`, `-error`, `-none`. */
  readonly testId = input.required<string>();
  /** The search box's name; without it there is no search. */
  readonly searchLabel = input('');
  readonly searchPlaceholder = input('');
  readonly search = input('');
  /** The most characters the search takes; `null` = no limit. */
  readonly searchMax = input<number | null>(null);
  readonly hasFilters = input(false);
  /** How many filters are set (the number on «تصفية»). */
  readonly filtersChosen = input(0);
  readonly lists = input<readonly ReadyList<TKey>[]>([]);
  readonly listsLabel = input('قوائم جاهزة');
  /** Lists that may be many (the departments) go on to a second line instead of scrolling; a phone still scrolls them. On a page frame
   * they would take the rows' room, so there they stay on one line, with a scrollbar to pull. */
  readonly listsWrap = input(false);

  /** On a phone the figures come after the rows, which they would push out of sight (association_docs#232). Not for figures that are pressed to
   * filter the list: those are met before it. */
  readonly figuresLast = input(false);

  /** The page brings its own cards: with rows on screen the frame draws no card and doesn't measure how many fit. Loading,
   * failure and an empty list keep the frame's one card. */
  readonly ownCards = input(false);
  readonly loading = input(false);
  readonly failed = input(false);
  /** The rows on screen: 0 shows the loading or the empty look. */
  readonly rowCount = input.required<number>();
  readonly errorMessage = input('تعذّر تحميل القائمة.');
  readonly emptyTitle = input('لا توجد نتائج.');
  readonly emptyHint = input('');
  /** Something narrows the empty list: it offers «عرض الكل», and the page clears its search and filters on `allShown`. */
  readonly canShowAll = input(false);
  /** For `amsFitRows`: one row's height, and what is not rows. On a page frame both are known (the rows of `styles/_list.scss` or of
   * an `ams-table` that is the list, the column titles and the pager), so a page there gives neither. */
  readonly rowHeight = input<number | null>(null);
  readonly reserve = input<number | null>(null);

  readonly searchTyped = output<string>();
  readonly filtersOpened = output<void>();
  readonly listPicked = output<TKey>();
  readonly retried = output<void>();
  readonly allShown = output<void>();
  readonly fitRows = output<number>();

  protected readonly inputValue = inputValue;

  // ─── the rows ────────────────────────────────────────────────────────────────────────────────────────────────────
  readonly table = signal<ListTable | null>(null);
  readonly pager = signal<TemplateRef<unknown> | null>(null);
  protected readonly tablePager = this.pager.asReadonly();
  private readonly listTable = computed(() => (this.table()?.asList() ? this.table() : null));
  private readonly narrow = mediaSignal(NARROW_QUERY);
  private readonly phone = mediaSignal(PHONE_QUERY);
  private readonly low = mediaSignal(LOW_QUERY);
  protected readonly figuresMove = computed(() => !!this.frame && this.phone());
  protected readonly oneRow = computed(() => this.rowHeight() ?? this.listTable()?.rowHeight() ?? (this.frame && this.narrow() ? ROW_CARD : ROW));
  protected readonly titles = computed(() => this.listTable()?.head() ?? (this.frame && this.narrow() ? 0 : TITLES));
  protected readonly notRows = computed(() => {
    const given = this.reserve();
    if (given !== null || !this.frame) return given ?? 130;
    return this.titles() + (this.phone() ? PAGER.phone : this.narrow() ? PAGER.narrow : this.low() ? PAGER.low : PAGER.wide);
  });
  /** The rows that fit: as many bars stand in their place while they load. */
  protected readonly fitted = signal(5);
  protected onFit(rows: number): void {
    this.fitted.set(rows);
    this.fitRows.emit(rows);
  }

  // ─── the page frame ──────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly frame = inject(AMS_PAGE_FRAME, { optional: true });
  /** The page around shows the title, so the list's buttons stand in its row. */
  protected readonly underTitle = computed(() => !!this.frame?.named());
  private readonly ends = viewChild<TemplateRef<unknown>>('ends');

  constructor() {
    givesFrame(this.frame?.ends, () => this.ends(), () => this.underTitle());
    effect(() => this.frame?.asideTaken.set(!this.underTitle()));
    inject(DestroyRef).onDestroy(() => this.frame?.asideTaken.set(false));
  }

  /** A reload keeps the rows on screen; only a list with nothing to show says it is loading. */
  protected readonly state = computed(() => {
    if (this.loading() && this.rowCount() === 0) return 'loading';
    if (this.failed()) return 'failed';
    return this.rowCount() === 0 ? 'empty' : 'rows';
  });
}
