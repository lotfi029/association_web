import { Component, computed, input, output, viewChildren } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPill } from '@ui/pill/pill';
import type { ReportCellVm, ReportLinkVm, ReportSortVm, ReportTableVm } from '@ui/report-shell/report-view-model';
import type { PrintedTable } from '@util/printed-report';
import { sortRows } from '@util/sort-rows';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from './table';
/** One row of a group table, wrapped with its position so two identical rows still get distinct ids. */
interface IndexedRow {
  readonly i: number;
  readonly row: unknown;
}

interface GroupTable {
  readonly title: string | null;
  readonly columns: readonly TableColumn[];
  readonly rows: readonly IndexedRow[];
  readonly cell: (row: IndexedRow, key: string) => ReportCellVm;
  readonly cellText: (row: IndexedRow, key: string) => string;
  readonly sort: ReportSortVm | null;
  readonly footer: Readonly<Record<string, string>> | null;
  readonly empty: string;
  readonly link: ReportLinkVm | null;
}

const textCell = (row: unknown, key: string): ReportCellVm => {
  const value = (row as Record<string, unknown> | null)?.[key];
  return { text: value === null || value === undefined ? '' : String(value) };
};

/** How a group orders its tables: see its inputs of the same names. */
export interface GroupOrder {
  readonly sortable: boolean;
  readonly serverSort: readonly string[] | null;
  readonly sort: ReportSortVm | null;
}

/** The tables as they are drawn, and as they are sent to be printed: the rows in order, the cells and the texts. */
function groupTables(tables: readonly ReportTableVm[], order: GroupOrder): readonly GroupTable[] {
  return tables.map((t, table) => {
    const cellOf = t.cell ?? textCell;
    const cell = (r: IndexedRow, key: string) => cellOf(r.row, key);
    const served = table === 0 ? order.serverSort : null;
    const valueOf = order.sortable && !served ? t.sortValue : undefined;
    const sorts = (key: string) => (served ? served.includes(key) : !!valueOf);
    const asked = order.sort;
    const sort = asked?.table === table && t.columns.some((c) => c.key === asked.key && sorts(c.key)) ? asked : null;
    const rows = t.rows.map((row, i) => ({ i, row }));
    return {
      title: t.title || null,
      columns: t.columns.map((c) => (sorts(c.key) ? { ...c, sortable: true } : c)),
      rows: valueOf && sort ? sortRows(rows, (r) => valueOf(r.row, sort.key), sort.descending) : rows,
      cell,
      cellText: (r: IndexedRow, key: string) => cell(r, key).text,
      sort,
      footer: t.footer ?? null,
      empty: t.empty ?? 'لا توجد بيانات مطابقة.',
      link: t.link ?? null,
    };
  });
}

/** The tables for the server's PDF (association_docs#260), with the columns that `group` shows: the person may have left some out. */
export function printedTables(tables: readonly ReportTableVm[], order: GroupOrder, group?: AmsTableGroup): readonly PrintedTable[] {
  return groupTables(tables, order).map((t, table) => {
    const shown = group?.shownColumns(table);
    const columns = t.columns.filter((c) => (shown ? shown.has(c.key) : c.visible !== false));
    const text = ({ text: name, code }: ReportCellVm): string => (code ? `${name}\n${code}` : name);
    return {
      title: t.title,
      columns: columns.map((c) => c.label),
      rows: t.rows.map((row) => columns.map((c) => text(t.cell(row, c.key)))),
      footer: t.footer && columns.map((c) => t.footer?.[c.key] ?? ''),
      empty: t.empty,
    };
  });
}

/**
 * UIA-R: one or several titled `ams-table`s, each with its own totals row and empty text — a report's body (finance's
 * statements show up to four). Replaces the finance screen's own `table.lines`, so every report table has the same
 * density, numeric alignment and card mode on a phone. It holds every row of a `sortable` report, so it orders them itself;
 * a page of rows the server sorted (`serverSort`) it never orders again.
 */
@Component({
  selector: 'ams-table-group',
  imports: [AmsCellTemplateDirective, AmsEmpty, AmsOpener, AmsPill, AmsTable, RouterLink],
  template: `
    @for (t of groups(); track $index) {
      <!-- Its rows are a list's: one height, a long name cut on one line. In cards and on paper it is whole. -->
      <div class="ams-table-group__item ams-table-list">
        @if (t.title) {
          <h3 class="ams-table-group__title" [attr.aria-level]="nested() ? 4 : null">{{ t.title }}</h3>
        }
        <ams-table
          [interactiveRows]="false"
          [dropsColumns]="false"
          [customizable]="!nested() && groups().length === 1"
          [columns]="t.columns"
          [rows]="t.rows"
          [rowId]="rowId"
          [cellText]="t.cellText"
          [footer]="t.footer"
          [label]="t.title ?? 'جدول التقرير'"
          [sort]="t.sort"
          (sortChanged)="sortChanged.emit({ table: $index, key: $event })"
        >
          @for (c of t.columns; track c.key) {
            <ng-template [amsCellTemplate]="c.key" let-row>
              @let cell = t.cell(row, c.key);
              @if (cell.tone) {
                <ams-pill [variant]="cell.tone">{{ cell.text }}</ams-pill>
              } @else if (cell.code || cell.open || cell.ltr) {
                <span class="ams-name">
                  @if (cell.open; as open) {
                    <span class="ams-cell" [title]="cell.text"><ams-opener [ltr]="!!cell.ltr" (click)="open()">{{ cell.text }}</ams-opener></span>
                  } @else {
                    <span class="ams-name__text ams-cell" [title]="cell.text" [attr.dir]="cell.ltr ? 'ltr' : null">{{ cell.text }}</span>
                  }
                  @if (cell.code) {
                    <bdi class="ams-name__code" dir="ltr">{{ cell.code }}</bdi>
                  }
                </span>
              } @else {
                <span class="ams-cell" [class.ams-cell--whole]="c.numeric || isShort(cell.text)" [title]="cell.text">{{ cell.text }}</span>
              }
            </ng-template>
          }
          <ams-empty amsTableEmpty [message]="t.empty" />
        </ams-table>
        @if (t.link; as link) {
          <p class="ams-table-group__link no-print"><a [routerLink]="link.path" [queryParams]="link.query">{{ link.label }}</a></p>
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--s4);
    }
    .ams-table-group__item {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--r-card);
      overflow: clip; /* not hidden: the column titles stick to what scrolls around the tables */
    }
    .ams-table-group__title {
      margin: 0;
      padding: var(--s4) var(--s5) var(--s2);
      font-size: var(--fs-body);
      font-weight: 700;
      color: var(--heading);
    }
    .ams-table-group__link {
      margin: 0;
      padding: var(--s3) var(--s5);
      font-size: var(--fs-sm);
    }
    .ams-table-group__link a {
      color: var(--accent-fg);
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    .ams-name {
      display: inline-flex;
      flex-direction: column;
      align-items: flex-start;
      line-height: 1.25;
    }
    .ams-name__text {
      font-weight: 700;
      color: var(--heading);
    }
    .ams-name__code {
      font-size: var(--fs-label);
      color: var(--text-2);
    }
    @media screen and (max-width: 560px) {
      .ams-table-group__link a {
        display: inline-flex;
        align-items: center;
        min-height: var(--ctl-h-touch);
      }
    }
  `,
})
export class AmsTableGroup {
  readonly tables = input.required<readonly ReportTableVm[]>();

  /** The tables hold the whole report, so their titles sort it. */
  readonly sortable = input(false);
  /** The columns the server sorts the first table's rows by: only their titles sort, and the rows stay as they came. */
  readonly serverSort = input<readonly string[] | null>(null);
  /** The tables sit under a section's title of their own (`ReportSectionVm`). */
  readonly nested = input(false);
  readonly sort = input<ReportSortVm | null>(null);
  readonly sortChanged = output<{ readonly table: number; readonly key: string }>();

  protected readonly rowId = (row: IndexedRow) => String(row.i);
  /** A text of up to 24 letters is never cut (`ams-table` in a list). */
  protected readonly isShort = (text: string | null | undefined): boolean => (text ?? '').length <= 24;

  protected readonly groups = computed(() => groupTables(this.tables(), { sortable: this.sortable(), serverSort: this.serverSort(), sort: this.sort() }));

  private readonly drawn = viewChildren<AmsTable<IndexedRow>>(AmsTable);
  /** The keys of the columns its `table`-th table shows. */
  shownColumns(table: number): ReadonlySet<string> | undefined {
    const columns = this.drawn()[table]?.effectiveColumns();
    return columns && new Set(columns.map((c) => c.key));
  }
}
