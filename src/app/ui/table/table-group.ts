import { Component, computed, input } from '@angular/core';
import { AmsEmpty } from '@ui/empty/empty';
import type { ReportTableVm } from '@ui/report-shell/report-view-model';
import { AmsTable, TableColumn } from './table';

/** One row of a group table, wrapped with its position so two identical rows still get distinct ids. */
interface IndexedRow {
  readonly i: number;
  readonly row: unknown;
}

interface GroupTable {
  readonly title: string | null;
  readonly columns: readonly TableColumn[];
  readonly rows: readonly IndexedRow[];
  readonly cellText: (row: IndexedRow, key: string) => string;
  readonly footer: Readonly<Record<string, string>> | null;
  readonly empty: string;
}

const textOf = (row: unknown, key: string): string => {
  const value = (row as Record<string, unknown> | null)?.[key];
  return value === null || value === undefined ? '' : String(value);
};

/**
 * UIA-R: one or several titled `ams-table`s, each with its own totals row and empty text — a report's body (finance's
 * statements show up to four). Replaces the finance screen's own `table.lines`, so every report table has the same
 * density, numeric alignment and card mode on a phone.
 */
@Component({
  selector: 'ams-table-group',
  imports: [AmsEmpty, AmsTable],
  template: `
    @for (t of groups(); track $index) {
      <div class="ams-table-group__item">
        @if (t.title) {
          <h3 class="ams-table-group__title">{{ t.title }}</h3>
        }
        <ams-table
          [interactiveRows]="false"
          [customizable]="groups().length === 1"
          [columns]="t.columns"
          [rows]="t.rows"
          [rowId]="rowId"
          [cellText]="t.cellText"
          [footer]="t.footer"
          [label]="t.title ?? 'جدول التقرير'"
        >
          <ams-empty amsTableEmpty [message]="t.empty" />
        </ams-table>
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
      overflow: hidden;
    }
    .ams-table-group__title {
      margin: 0;
      padding: var(--s4) var(--s5) var(--s2);
      font-size: var(--fs-body);
      font-weight: 700;
      color: var(--heading);
    }
  `,
})
export class AmsTableGroup {
  readonly tables = input.required<readonly ReportTableVm[]>();

  protected readonly rowId = (row: IndexedRow) => String(row.i);

  protected readonly groups = computed<readonly GroupTable[]>(() =>
    this.tables().map((t) => {
      const text = t.cellText ?? textOf;
      return {
        title: t.title || null,
        columns: t.columns,
        rows: t.rows.map((row, i) => ({ i, row })),
        cellText: (r: IndexedRow, key: string) => text(r.row, key),
        footer: t.footer ?? null,
        empty: t.empty ?? 'لا توجد بيانات مطابقة.',
      };
    }),
  );
}
