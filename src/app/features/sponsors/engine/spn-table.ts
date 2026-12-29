import type { TableColumn } from '@ui/table/table';

/** One column of a read-only SPN table: its `ams-table` column plus the text the table, its card view and its search show. */
export interface SpnColumn<T> extends TableColumn {
  readonly text: (row: T) => string;
}

/** A read-only SPN table for `ams-table`: the columns and one `cellText` built from them (no second copy of the cell rules). */
export interface SpnTable<T> {
  readonly columns: readonly TableColumn[];
  readonly cellText: (row: T, key: string) => string;
}

export function spnTable<T>(columns: readonly SpnColumn<T>[]): SpnTable<T> {
  const byKey = new Map(columns.map((c) => [c.key, c.text]));
  return {
    columns: columns.map((c) => ({ key: c.key, label: c.label, numeric: c.numeric, visible: c.visible, stackRole: c.stackRole, hideAt: c.hideAt, rowHeader: c.rowHeader })),
    cellText: (row, key) => byKey.get(key)?.(row) ?? '',
  };
}
