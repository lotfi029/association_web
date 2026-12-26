import type { PillVariant } from '@ui/pill/pill';
import type { ReportCellVm } from './report-view-model';

/** A column of a report's registry: what a cell says, and what goes with it. `TRef` names a record that opens. */
export interface ReportColumn<TRow, TCtx, TRef> {
  readonly key: string;
  readonly label: string;
  /** Method-shorthand signatures (bivariant), so a column of one row type fits a list of `unknown` rows. */
  value(row: TRow, ctx: TCtx): string;
  /** The code of what the cell names, shown under the name. */
  code?(row: TRow): string | null;
  /** The record the name opens. */
  record?(row: TRow, ctx: TCtx): TRef | null;
  /** A status: its words in a pill of this tone. */
  tone?(row: TRow): PillVariant | null;
  /** The cell is a document's number. */
  readonly ltr?: boolean;
  /** The permission without which the server keeps the column's values back: its title does not sort then. */
  readonly needs?: string;
}

/** The columns the endpoint of a paged report sorts by, under the same keys: every one, or those named. */
export type ServerSort = 'columns' | readonly string[];

/** The keys this person may sort `report` by; undefined when its server does not sort it. */
export function sortKeysOf(
  report: { readonly serverSort?: ServerSort; readonly columns?: readonly { readonly key: string; readonly needs?: string }[] } | undefined,
  has: (permission: string) => boolean,
): readonly string[] | undefined {
  const sorts = report?.serverSort;
  if (!sorts) return undefined;
  return (report.columns ?? []).filter((c) => (sorts === 'columns' || sorts.includes(c.key)) && (!c.needs || has(c.needs))).map((c) => c.key);
}

/** One cell of `column` as the shell draws it; `opens` answers what opens the record, if this person may. */
export function reportCell<TRow, TCtx, TRef>(
  column: ReportColumn<TRow, TCtx, TRef> | undefined,
  row: TRow,
  ctx: TCtx,
  opens: (record: TRef | null | undefined) => (() => void) | undefined,
): ReportCellVm {
  if (!column) return { text: '' };
  return { text: column.value(row, ctx), code: column.code?.(row), tone: column.tone?.(row), ltr: column.ltr, open: opens(column.record?.(row, ctx)) };
}
