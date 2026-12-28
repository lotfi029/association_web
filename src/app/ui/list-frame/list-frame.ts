import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsFitRows } from '@ui/fit-rows/fit-rows';
import { AmsIcon } from '@ui/icon/icon';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { inputValue } from '@util/dom';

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
 * Slots: `[listSummary]` one line under the title, `[listFigures]` the page's figures above the search, `[listCreate]` the one create button (fixed at the bottom on a phone),
 * `[listActions]` other buttons, `[listChosen]` the chosen filters, the default slot the rows (`styles/_list.scss`),
 * `[listPager]` the pager, or what else stays under the rows.
 * A page whose rows are in groups sets `ownCards`: it brings a card for each group, and the frame only spaces them. While it has
 * no rows to show (loading, failed, empty) the frame still says so in its one card.
 */
@Component({
  selector: 'ams-list-frame',
  imports: [AmsButton, AmsCard, AmsFitRows, AmsIcon, AmsLoadError, AmsLoading, NgTemplateOutlet],
  template: `
    <header class="ams-list__head">
      <div>
        <h1>{{ heading() }}</h1>
        <div class="ams-list__summary"><ng-content select="[listSummary]" /></div>
      </div>
      <div class="ams-list__actions">
        <ng-content select="[listActions]" />
        <div class="ams-list__create ams-main"><ng-content select="[listCreate]" /></div>
      </div>
    </header>

    <ng-content select="[listFigures]" />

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
      <div class="ams-list__cards" [attr.aria-busy]="loading()"><ng-container [ngTemplateOutlet]="rows" /></div>
    } @else {
      <ams-card class="ams-list__card" [flush]="true">
        <div class="ams-list__rows ams-frame-scroll" amsFitRows [rowHeight]="rowHeight()" [reserve]="reserve()" (fitRows)="fitRows.emit($event)" [attr.aria-busy]="loading()">
          @switch (state()) {
            @case ('loading') {
              <ams-loading />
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
        </div>
        @if (!ownCards()) {
          <ng-container [ngTemplateOutlet]="pager" />
        }
      </ams-card>
    }
    @if (ownCards()) {
      <ng-container [ngTemplateOutlet]="pager" />
    }
  `,
  styleUrl: './list-frame.scss',
  host: { style: 'display: block' },
})
export class AmsListFrame<TKey extends string = string> {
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
  /** Lists that may be many (the departments) go on to a second line instead of scrolling; a phone still scrolls them. */
  readonly listsWrap = input(false);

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
  /** For `amsFitRows`: one row's height, and what is not rows. On a page frame that is the column titles and the pager. */
  readonly rowHeight = input(76);
  readonly reserve = input(130);

  readonly searchTyped = output<string>();
  readonly filtersOpened = output<void>();
  readonly listPicked = output<TKey>();
  readonly retried = output<void>();
  readonly allShown = output<void>();
  readonly fitRows = output<number>();

  protected readonly inputValue = inputValue;

  /** A reload keeps the rows on screen; only a list with nothing to show says it is loading. */
  protected readonly state = computed(() => {
    if (this.loading() && this.rowCount() === 0) return 'loading';
    if (this.failed()) return 'failed';
    return this.rowCount() === 0 ? 'empty' : 'rows';
  });
}
