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
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { AmsButton } from '@ui/button/button';
import { AmsWholeRows } from '@ui/fit-rows/whole-rows';
import { AmsIcon } from '@ui/icon/icon';
import { AmsSelectionBar } from '@ui/selection-bar/selection-bar';
import { useFixedPopup } from '@ui/overlay/fixed-popup';
import { FocusReturn } from '@ui/overlay/focus-return';
import { Paper } from '@util/paper';
import { AMS_LIST_ROWS, type ListTable } from './list-rows';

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
  /** The column names its row (who, which order): a screen reader says it with each of the row's cells. */
  readonly rowHeader?: boolean;
  /** With less room than the table needs on a desktop its columns go one by one, and it stays a table (`dropsColumns`): the lowest number first, then those
   * with a `hideAt`, then the others from the last one; one that still fits when a wide one has gone stays. What names the row, its state and its buttons never go. */
  readonly drops?: number;
  /** This column's width in px, so that several tables under each other line up; the columns without one share the rest. */
  readonly width?: number;
  /** `asList`: while the text of another column is cut, a long text of this one asks for this many px and no more (a third of them under a desktop's
   * width), so the others take the room first: a person's name beside their roles. A desktop that lacks even this leaves the column out by its
   * `drops`. */
  readonly asks?: number;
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

/** From this width of the window, and with this much room, a table stays a table: the desktop of the spec, and the least width of a table (`table.scss`). */
const DESKTOP = 1181;
const TABLE_ROOM = 760;
const FEW = 5;

/** `asList`: a row of the table, its column titles (less one pixel: a row that lacks a part of a pixel still fits), about one card, and the line of
 * its «تخصيص الأعمدة» button. */
const LIST_ROW = 56;
const LIST_HEAD = 43;
const LIST_CARD = 180;
const LIST_TOOLS = 47;
/** `asList`: a text of up to this many letters is never cut; a longer one gives way with «…» when the table is short of room. */
const KEPT_WHOLE = 24;

/** A text of the rows is cut, in a column that does not say how much it asks for. */
function otherTextIsCut(table: HTMLElement): boolean {
  return [...table.querySelectorAll('tbody :is(.ams-row__name, .ams-cell:not(.ams-cell--asks))')].some((e) => e.scrollHeight > e.clientHeight + 1);
}

@Component({
  selector: 'ams-table',
  imports: [NgTemplateOutlet, AmsButton, AmsIcon, AmsSelectionBar, AmsWholeRows],
  templateUrl: './table.html',
  styleUrl: './table.scss',
  host: { style: 'display: block' },
})
export class AmsTable<T> implements AfterContentInit, ListTable {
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
  /**
   * The table is the list of its page (association_docs#254): every row has one height with its content in the middle, a long text is cut
   * with «…», and on a page frame its rows scroll under fixed titles. For one table of a page: a record that holds several leaves it off,
   * and its content scrolls. A cell of two lines uses `ams-row__name` and `ams-row__sub` (`styles/_list.scss`); the column of the
   * row's buttons is the last one, with `stackRole: 'action'`.
   */
  readonly asList = input(false);
  /** Its rows are like a list's, each text on one line, but the table is one of several parts of its page: it does not scroll by itself. */
  readonly oneLine = input(false);
  protected readonly listed = computed(() => this.asList() || this.oneLine());
  /** On a desktop a table that lacks room leaves its least important columns out (`TableColumn.drops`); its button «تخصيص الأعمدة» shows which, and brings
   * them back. False for a report, whose columns are the report, and where the person chose the columns: cards then. */
  readonly dropsColumns = input(true);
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
  /** The columns left out for want of room, and the room there was. */
  private readonly dropped = signal<ReadonlySet<string>>(new Set());
  private droppedIn = 0;
  /** It has the button of the columns: also where columns are left out and a row opens nothing that would show them. */
  protected readonly choosable = computed(() => this.customizable() || (!this.interactiveRows() && this.dropsColumns() && (this.visibleKeys() !== null || (!this.onPaper() && this.dropped().size > 0))));
  /** Its columns stand closer, before it is cards. */
  protected readonly close = signal(false);
  /** The columns that say how much they ask for take no more, and the room there was. */
  protected readonly yields = signal(false);
  private yieldedIn = 0;
  protected readonly popoverOpen = signal(false);

  /** The columns it shows now. */
  readonly effectiveColumns = computed(() => {
    const visible = this.visibleKeys();
    const all = this.columns();
    if (!visible) {
      return all.filter((c) => c.visible !== false && (this.onPaper() || !this.dropped().has(c.key)));
    }
    return all.filter((c) => visible.has(c.key));
  });

  // UIA-R: `screen` — on paper the table stays a table (A4 is narrower than the card threshold).
  private readonly mediaQuery = window.matchMedia(`screen and (max-width: ${CARD_BREAKPOINT_PX}px)`);
  protected readonly isNarrow = signal(this.mediaQuery.matches);
  // RD2 (U1): the stacked mode's card switch is `bp-phone` (560px, `styles/_breakpoints.scss`).
  private readonly phoneQuery = window.matchMedia('screen and (max-width: 560px)');
  protected readonly isPhone = signal(this.phoneQuery.matches);
  /** association_docs#254: a table never scrolls to the side. This is the width it needs, while it has less: it is cards then, whatever the
   * width of the window (a side window, two tables beside each other). On paper it is a table again. */
  private readonly needs = signal<number | null>(null);
  private readonly onPaper = inject(Paper).on;
  protected readonly cardMode = computed(() => !this.onPaper() && ((this.stack() ? this.isPhone() : this.isNarrow()) || this.needs() !== null));

  private readonly list = inject(AMS_LIST_ROWS, { optional: true });
  /** On a page frame the rows scroll here; in a list (`ams-list-frame`) that one scrolls them. */
  protected readonly scrolls = computed(() => this.asList() && !this.list);
  readonly rowHeight = computed(() => (this.cardMode() ? LIST_CARD : LIST_ROW));
  readonly head = computed(() => (this.cardMode() ? (this.choosable() ? LIST_TOOLS : 0) : LIST_HEAD));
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

    useFixedPopup(() => this.popoverOpen(), '.ams-popwrap', '.ams-pop', 240);
    this.list?.table.set(this);
    inject(DestroyRef).onDestroy(() => this.list?.table.update((t) => (t === this ? null : t)));
    // Other columns need another width.
    effect(() => {
      this.columns();
      this.visibleKeys();
      this.needs.set(null);
      this.dropped.set(new Set());
      this.close.set(false);
    });
    // Other rows may have shorter texts.
    effect(() => {
      this.rows();
      this.effectiveColumns();
      this.yields.set(false);
    });
    // And they may need less room: all the columns are tried again, before anything is drawn. (Apart from the one above, which every left-out column runs.)
    effect(() => {
      this.rows();
      untracked(() => {
        if (this.dropped().size) this.dropped.set(new Set());
        this.close.set(false);
      });
    });
    afterRenderEffect(() => {
      this.rows();
      this.effectiveColumns();
      this.close();
      this.yields();
      this.cardMode();
      untracked(() => this.fitWidth(host));
    });
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => this.fitWidth(host));
      observer.observe(host);
      inject(DestroyRef).onDestroy(() => observer.disconnect());
    }
  }

  /** A table wider than its room leaves out columns, or is cards; it is whole again once the room is as wide as it was. */
  private fitWidth(host: HTMLElement): void {
    const room = host.clientWidth;
    if (!room || this.onPaper()) return;
    const needs = this.needs();
    if (needs !== null) {
      if (room >= needs) this.needs.set(null);
      return;
    }
    if ((this.dropped().size || this.close()) && room > this.droppedIn + 1) {
      this.dropped.set(new Set());
      this.close.set(false);
      return;
    }
    if (this.yields() && room > this.yieldedIn + 1) {
      this.yields.set(false);
      return;
    }
    const table = host.querySelector<HTMLElement>('.ams-tablewrap > table');
    if (!table) return;
    if (table.offsetWidth <= room + 1) {
      if (this.yields() || !this.effectiveColumns().some((c) => c.asks) || !otherTextIsCut(table)) return;
      this.yieldedIn = room;
      this.yields.set(true);
      return;
    }
    if (window.innerWidth >= DESKTOP && room >= TABLE_ROOM) {
      // Of a few columns each says much: they stand closer first.
      const may = this.dropsColumns() && this.visibleKeys() === null && (this.close() || this.columns().length > FEW);
      const out = may ? this.leavesOut(table, room) : [];
      if (out.length || !this.close()) {
        this.droppedIn = room;
        if (out.length) this.dropped.update((d) => new Set([...d, ...out]));
        else this.close.set(true);
        return;
      }
    }
    // Cards show every column.
    this.dropped.set(new Set());
    this.close.set(false);
    this.needs.set(table.offsetWidth);
  }

  /** The columns to leave out of a table that is wider than its room: the least important first, until it fits. A wide one that went last may leave
   * room for some that went before it: those stay, the most important first. Each column of a table that is too wide is as narrow as it can be, so what
   * its title measures is what it takes. */
  private leavesOut(table: HTMLElement, room: number): readonly string[] {
    const rank = (c: TableColumn, i: number): number => c.drops ?? (c.hideAt ? { phone: 100, drawer: 200, tablet: 100 }[c.hideAt] : 1000) - i;
    const titles = table.querySelectorAll<HTMLElement>('thead th:not(.ams-table-tick)');
    const may = this.effectiveColumns()
      .map((c, i) => ({ c, rank: rank(c, i), width: titles[i]?.offsetWidth ?? 0 }))
      .filter(({ c }) => !c.rowHeader && (!c.stackRole || c.stackRole === 'wide'))
      .sort((a, b) => a.rank - b.rank);
    let over = table.offsetWidth - room;
    const out: typeof may = [];
    for (const one of may) {
      if (over <= 1) break;
      out.push(one);
      over -= one.width;
    }
    const stays = new Set<string>();
    for (const { c, width } of [...out].reverse()) {
      if (over + width > 0) continue;
      stays.add(c.key);
      over += width;
    }
    return out.map(({ c }) => c.key).filter((key) => !stays.has(key));
  }

  /** The column that names the rows of a list keeps room for a few words. */
  protected keepsName(col: TableColumn): boolean {
    return this.asList() && this.dropsColumns() && this.visibleKeys() === null && (!!col.rowHeader || col.stackRole === 'main');
  }

  /** A cell's text is short enough to stay whole (`asList`). */
  protected keptWhole(col: TableColumn, text: string | null | undefined): boolean {
    return !!col.numeric || (text ?? '').length <= KEPT_WHOLE;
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
      this.visibleKeys() ?? new Set(this.effectiveColumns().map((c) => c.key));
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
      return this.columns().find((c) => c.key === key)?.visible !== false && !this.dropped().has(key);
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
