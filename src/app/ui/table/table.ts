import {
  AfterContentInit,
  Component,
  ContentChildren,
  DestroyRef,
  Directive,
  ElementRef,
  Input,
  QueryList,
  TemplateRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { AmsButton } from '@ui/button/button';
import { AmsIcon } from '@ui/icon/icon';
import { FocusReturn } from '@ui/overlay/focus-return';

export interface TableColumn {
  readonly key: string;
  readonly label: string;
  readonly numeric?: boolean;
  /** Initial visibility; the column-customization popover can still toggle it. */
  readonly visible?: boolean;
  /** RD2 (redesign v2, U1): this column's place in a stacked card (only with `[stack]="true"`, below `bp-phone`):
   * `main` = the card's title (no label), `end` = the top corner, `wide` = a full-width field, `action` = the footer. */
  readonly stackRole?: 'main' | 'end' | 'wide' | 'action';
  /** RD2 (U1): hide this column at and below a width - `tablet` (`bp-tablet`, 1180), `drawer` (`bp-narrow`, 900) or
   * `phone` (`bp-phone`, 560, i.e. left out of the stacked card). */
  readonly hideAt?: 'tablet' | 'drawer' | 'phone';
  /** The title is a button that asks to sort by this column (`sortChanged`); the host orders the rows and says so in `sort`. */
  readonly sortable?: boolean;
  /** This column's width in px, so that several tables under each other line up; the columns without one share the rest. */
  readonly width?: number;
}

/** The column the rows are in order of. */
export interface TableSort {
  readonly key: string;
  readonly descending: boolean;
}

/**
 * `<ng-template [amsCellTemplate]="'status'" let-row>...</ng-template>` — a custom cell renderer
 * for one column (pills, nested components), keyed by column `key`. Columns without a matching
 * template fall back to the table's `cellText()` function. This is what lets column visibility
 * stay centralized in `ams-table` (it decides which `<td>`s to render at all) while still
 * allowing per-column custom rendering — a single whole-row template couldn't do both at once.
 */
@Directive({ selector: 'ng-template[amsCellTemplate]' })
export class AmsCellTemplateDirective<T> {
  @Input('amsCellTemplate') columnKey = '';
  readonly templateRef = inject(TemplateRef<{ $implicit: T; row: T }>);

  // The `ctx` param is only used in the `is` type predicate below, which Angular's template
  // type-checker reads statically. There is no way to satisfy the unused-vars rule here and keep
  // the predicate's subject matching one of the function's declared parameters, which TS requires.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  static ngTemplateContextGuard<T>(_dir: AmsCellTemplateDirective<T>, ctx: unknown): ctx is { $implicit: T; row: T } {
    return true;
  }
}

/**
 * Ported from the prototype's table/.toolbar/.selbar/.pop rules — 46px rows, sticky 40px header,
 * hover `--hover`, right-aligned numerics (`.num`), bulk-select, column customization.
 *
 * R3's responsive fallback lives here, once, so no feature screen has to think about it: below
 * the card-switch threshold this renders a stacked card list instead of a table, reusing the
 * same column labels/values as the desktop view (custom cell templates render in the card too —
 * the identity/status information isn't lost on mobile, just laid out differently: label above
 * value instead of a table cell).
 *
 * W4 fix, corrected by the Session A review (S3): the threshold is 1080px, not `bp-narrow`
 * (900px) — deliberately *not* matching the sidebar's own collapse point. At 901px+ the sidebar
 * is still the full 256px desktop column (`--sidebar` token) plus ~64px of page padding, leaving
 * a content track narrower than `table`'s own `min-width: 760px` (`table.scss:74`) until roughly
 * 1080px (256 + 64 + 760). The first attempt reused `bp-tablet` (1180px) since it was an existing
 * breakpoint rather than a new number, but that over-corrects: at 1180px the content track is
 * already ~860px, comfortably above 760px, so 1081–1180px was being switched to cards for no
 * reason. `CARD_BREAKPOINT_PX` below is table-specific — derived from this table's own
 * `min-width`, not from the prototype's three chrome breakpoints in `_breakpoints.scss` (`bp-tablet`
 * governs `.split`/`.half` stacking, an unrelated concern) — so it stays local to this file rather
 * than joining that shared, owner-approved set.
 */
/** See the class doc comment above (S3) for how this number was derived. */
export const CARD_BREAKPOINT_PX = 1080;

@Component({
  selector: 'ams-table',
  imports: [NgTemplateOutlet, AmsButton, AmsIcon],
  templateUrl: './table.html',
  styleUrl: './table.scss',
  host: { style: 'display: block' },
})
export class AmsTable<T> implements AfterContentInit {
  readonly columns = input.required<readonly TableColumn[]>();
  readonly rows = input.required<readonly T[]>();
  readonly rowId = input.required<(row: T) => string>();
  readonly cellText = input.required<(row: T, key: string) => string>();
  readonly selectable = input(false);
  readonly selectedIds = model<ReadonlySet<string>>(new Set());
  readonly rowClicked = output<T>();
  /** C-6: false where the host binds no `(rowClicked)` — such rows are not focusable and open nothing. */
  readonly interactiveRows = input(true);
  /** W12: cell templates a wrapper (`ams-paged-table`) collected from its own content and hands on — Angular's
   * content queries don't see templates re-projected through a wrapper's `<ng-content>`. Own templates win. */
  readonly forwardedTemplates = input<readonly AmsCellTemplateDirective<T>[]>([]);
  /** UIA-R: a totals row under the body (`<tfoot>`; a «الإجمالي» card in card mode), text per column key. */
  readonly footer = input<Readonly<Record<string, string>> | null>(null);
  /** UIA-R: the scroll region's accessible name (a report table's title). */
  readonly label = input('جدول البيانات');
  /** UIA-R: false hides the column-customization button (a report's several small tables). */
  readonly customizable = input(true);
  /** RD2 (U1): the stacked mode - a table down to `bp-phone` (columns with `hideAt` drop out on the way), then a card per
   * row laid out by `stackRole`. Off (the default) keeps the 1080px card switch every other table uses. */
  readonly stack = input(false);
  /** The sort in use, shown on its title (↑ / ↓); the other `sortable` titles show ↕. Cards have no titles, so no sorting. */
  readonly sort = input<TableSort | null>(null);
  /** A sortable title was pressed: its column's key. */
  readonly sortChanged = output<string>();

  @ContentChildren(AmsCellTemplateDirective)
  private cellTemplateList!: QueryList<AmsCellTemplateDirective<T>>;

  protected readonly cellTemplates = new Map<string, TemplateRef<{ $implicit: T; row: T }>>();

  ngAfterContentInit(): void {
    const sync = () => {
      this.cellTemplates.clear();
      for (const t of this.cellTemplateList) {
        this.cellTemplates.set(t.columnKey, t.templateRef);
      }
    };
    sync();
    this.cellTemplateList.changes.subscribe(sync);
  }

  protected templateFor(key: string): TemplateRef<{ $implicit: T; row: T }> | undefined {
    return this.cellTemplates.get(key) ?? this.forwardedTemplates().find((t) => t.columnKey === key)?.templateRef;
  }

  protected readonly visibleKeys = signal<Set<string> | null>(null);
  protected readonly popoverOpen = signal(false);

  protected readonly effectiveColumns = computed(() => {
    const visible = this.visibleKeys();
    const all = this.columns();
    if (!visible) {
      return all.filter((c) => c.visible !== false);
    }
    return all.filter((c) => visible.has(c.key));
  });

  // UIA-R: `screen` — on paper the table stays a table (A4 is narrower than the card threshold).
  private readonly mediaQuery = window.matchMedia(`screen and (max-width: ${CARD_BREAKPOINT_PX}px)`);
  protected readonly isNarrow = signal(this.mediaQuery.matches);
  // RD2 (U1): the stacked mode's card switch is `bp-phone` (560px, `styles/_breakpoints.scss`).
  private readonly phoneQuery = window.matchMedia('screen and (max-width: 560px)');
  protected readonly isPhone = signal(this.phoneQuery.matches);
  protected readonly cardMode = computed(() => (this.stack() ? this.isPhone() : this.isNarrow()));
  /** The stacked card's fields, in their role groups. */
  protected readonly stackMain = computed(() => this.effectiveColumns().filter((c) => c.stackRole === 'main'));
  protected readonly stackEnd = computed(() => this.effectiveColumns().filter((c) => c.stackRole === 'end'));
  protected readonly stackBody = computed(() =>
    this.effectiveColumns().filter((c) => !c.stackRole || c.stackRole === 'wide').filter((c) => c.hideAt !== 'phone'),
  );
  protected readonly stackAction = computed(() => this.effectiveColumns().filter((c) => c.stackRole === 'action'));

  private readonly focusReturn = inject(FocusReturn);

  constructor() {
    const listener = (event: MediaQueryListEvent) => this.isNarrow.set(event.matches);
    this.mediaQuery.addEventListener('change', listener);
    const phoneListener = (event: MediaQueryListEvent) => this.isPhone.set(event.matches);
    this.phoneQuery.addEventListener('change', phoneListener);
    inject(DestroyRef).onDestroy(() => {
      this.mediaQuery.removeEventListener('change', listener);
      this.phoneQuery.removeEventListener('change', phoneListener);
    });
    // CW-6 / C-3: after every render (a reload's new rows included), hand focus back to the row a closed overlay was
    // opened from, if focus was lost (`ui/overlay/focus-return.ts`).
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    afterRenderEffect(() => {
      this.rows();
      this.cardMode();
      this.focusReturn.claim(host);
    });
  }

  /** A press on a control inside the row (a button, a link, a field) is that control's own, never the row's. */
  private onControl(event: Event): boolean {
    return !!(event.target as Element | null)?.closest('button, a, input, select, textarea');
  }

  /** A row was opened (click or Enter) — remembered as the opener of the overlay it opens (C-3). */
  protected onRowClick(event: Event, row: T): void {
    if (!this.interactiveRows() || this.onControl(event)) return;
    this.focusReturn.activated(this.rowId()(row));
    this.rowClicked.emit(row);
  }

  protected toggleColumn(key: string): void {
    const current =
      this.visibleKeys() ?? new Set(this.columns().filter((c) => c.visible !== false).map((c) => c.key));
    const next = new Set(current);
    if (next.has(key)) {
      next.delete(key);
    } else {
      next.add(key);
    }
    this.visibleKeys.set(next);
  }

  protected isColumnVisible(key: string): boolean {
    const visible = this.visibleKeys();
    if (!visible) {
      return this.columns().find((c) => c.key === key)?.visible !== false;
    }
    return visible.has(key);
  }

  protected readonly allSelected = computed(() => {
    const rows = this.rows();
    if (rows.length === 0) return false;
    const selected = this.selectedIds();
    return rows.every((row) => selected.has(this.rowId()(row)));
  });

  protected toggleAll(): void {
    if (this.allSelected()) {
      this.selectedIds.set(new Set());
    } else {
      this.selectedIds.set(new Set(this.rows().map((row) => this.rowId()(row))));
    }
  }

  /** A11Y-1: Enter on a focused row opens it — never an Enter that started on a control or the selection checkbox. */
  protected onRowEnter(event: Event, row: T): void {
    if (!this.interactiveRows() || this.onControl(event) || (event.target as Element | null)?.closest('.ams-table-tick, .ams-checkbox')) return;
    event.preventDefault();
    this.focusReturn.activated(this.rowId()(row));
    this.rowClicked.emit(row);
  }

  protected toggleRow(id: string, event: Event): void {
    event.stopPropagation();
    const next = new Set(this.selectedIds());
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    this.selectedIds.set(next);
  }

  /** RD2 (U1): the column's hide-at class (`styles` hide it with the shared breakpoint mixins). */
  protected hideClass(col: TableColumn): string {
    return [col.numeric ? 'num' : '', col.hideAt ? `ams-col--hide-${col.hideAt}` : ''].filter(Boolean).join(' ');
  }

  protected ariaSort(col: TableColumn): 'ascending' | 'descending' | 'none' | null {
    if (!col.sortable) return null;
    const sort = this.sort();
    if (sort?.key !== col.key) return 'none';
    return sort.descending ? 'descending' : 'ascending';
  }

  protected isSelected(id: string): boolean {
    return this.selectedIds().has(id);
  }
}
