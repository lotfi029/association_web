import { Component, computed, input, output } from '@angular/core';
import { AmsCard } from '@ui/card/card';
import { AmsFitRows } from '@ui/fit-rows/fit-rows';
import { AmsIcon } from '@ui/icon/icon';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';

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
 * Slots: `[listCreate]` the one create button (fixed at the bottom on a phone), `[listActions]` other buttons,
 * `[listChosen]` the chosen filters, the default slot the rows (`styles/_list.scss`), `[listPager]` the pager.
 */
@Component({
  selector: 'ams-list-frame',
  imports: [AmsCard, AmsFitRows, AmsIcon, AmsLoadError, AmsLoading],
  template: `
    <header class="ams-list__head">
      <h1>{{ heading() }}</h1>
      <div class="ams-list__actions">
        <ng-content select="[listActions]" />
        <div class="ams-list__create"><ng-content select="[listCreate]" /></div>
      </div>
    </header>

    @if (searchLabel() || hasFilters()) {
      <div class="ams-list__find">
        @if (searchLabel(); as label) {
          <div class="ams-list__search">
            <ams-icon name="search" [size]="20" />
            <input
              type="search"
              [attr.aria-label]="label"
              [placeholder]="searchPlaceholder()"
              [value]="search()"
              (input)="searchTyped.emit($any($event.target).value)"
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
      <div class="ams-list__ready" role="group" aria-label="قوائم جاهزة">
        @for (l of lists(); track l.key) {
          <button type="button" class="ams-list__pick" [class.is-on]="l.on" [attr.aria-pressed]="l.on" (click)="listPicked.emit(l.key)" [attr.data-testid]="'ready-' + l.key">
            {{ l.label }} <span class="ams-list__n" dir="ltr">{{ l.count ?? '—' }}</span>
          </button>
        }
      </div>
    }
    <ng-content select="[listChosen]" />

    <ams-card class="ams-list__card" [flush]="true">
      <div class="ams-list__rows" amsFitRows [rowHeight]="rowHeight()" [reserve]="reserve()" (fitRows)="fitRows.emit($event)" [attr.aria-busy]="loading()">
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
            </div>
          }
          @default {
            <ng-content />
          }
        }
      </div>
      <ng-content select="[listPager]" />
    </ams-card>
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
  readonly hasFilters = input(false);
  /** How many filters are set (the number on «تصفية»). */
  readonly filtersChosen = input(0);
  readonly lists = input<readonly ReadyList<TKey>[]>([]);

  readonly loading = input(false);
  readonly failed = input(false);
  /** The rows on screen: 0 shows the loading or the empty look. */
  readonly rowCount = input.required<number>();
  readonly errorMessage = input('تعذّر تحميل القائمة.');
  readonly emptyTitle = input('لا توجد نتائج.');
  readonly emptyHint = input('');
  /** For `amsFitRows`: one row's height, and what stays under the rows. */
  readonly rowHeight = input(76);
  readonly reserve = input(130);

  readonly searchTyped = output<string>();
  readonly filtersOpened = output<void>();
  readonly listPicked = output<TKey>();
  readonly retried = output<void>();
  readonly fitRows = output<number>();

  /** A reload keeps the rows on screen; only a list with nothing to show says it is loading. */
  protected readonly state = computed(() => {
    if (this.loading() && this.rowCount() === 0) return 'loading';
    if (this.failed()) return 'failed';
    return this.rowCount() === 0 ? 'empty' : 'rows';
  });
}
