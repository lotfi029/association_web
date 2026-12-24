import { type PagedRows, pageThrough } from '@util/page-through';
import type { ReadAllRows, ReportTableVm } from './report-view-model';

/** Where a paged report's rows come from, with the filters applied when the reading starts. */
export interface ReportRowSource {
  /** The table on screen: its columns and texts stay, its rows become all of them. */
  readonly table: ReportTableVm | undefined;
  /** The base of `fetchPage`'s page. */
  readonly firstPage: 0 | 1;
  readonly fetchPage: (page: number, pageSize: number) => Promise<PagedRows<unknown>>;
  /** What the rows still need before they are shown (their names); a rejection fails the reading. */
  readonly ready?: (rows: readonly unknown[]) => Promise<void>;
}

/** A screen's `readAll`: every page joined into its one table. `source` is null when the report cannot run. */
export function readAllRows(source: () => ReportRowSource | null, messageOf: (error: unknown) => string): ReadAllRows {
  return async (progress) => {
    try {
      const from = source();
      if (!from?.table) return { error: messageOf(null) };
      const { items, totalCount } = await pageThrough(from.fetchPage, { firstPage: from.firstPage, onPage: progress });
      await from.ready?.(items);
      return { tables: [{ ...from.table, rows: items }], loaded: items.length, total: totalCount };
    } catch (error: unknown) {
      return { error: messageOf(error) };
    }
  };
}
