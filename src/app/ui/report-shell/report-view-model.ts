import type { Signal, TemplateRef } from '@angular/core';
import type { FieldOption } from '@ui/field/field';
import type { PillVariant } from '@ui/pill/pill';
import type { TableColumn, TableSort } from '@ui/table/table';
import type { SortValue } from '@util/sort-rows';

/**
 * UIA-R [W2]: what a report screen hands to `ams-report-shell` — types only. The shell lives in `ui/`, which may import
 * only `ui/` and `util/`, so these sit beside it (they name `FieldOption` / `TableColumn`); each feature keeps its own
 * adapter from its registry to these shapes.
 */

/** The editor a custom filter supplies (a picker the screen owns): the value shown and a setter, applied at once. */
export interface ReportFilterEditorCtx {
  readonly $implicit: string;
  readonly value: string;
  readonly label: string;
  readonly set: (value: string | null) => void;
}

export type ReportFilterKind = 'select' | 'date' | 'month' | 'text' | 'number' | 'checkbox' | 'custom';

export interface ReportFilterVm {
  readonly param: string;
  readonly label: string;
  /** The report does not run without it (registry `requires`). */
  readonly required: boolean;
  readonly kind: ReportFilterKind;
  readonly options?: readonly FieldOption[];
  /** A value as text («كل المخازن», «01/10/2026», a picked name), for the paper and the Excel sheet. */
  readonly display: (value: string) => string;
  readonly editor?: TemplateRef<ReportFilterEditorCtx>;
  /** `kind: 'month'`: the latest month the picker offers. */
  readonly maxDate?: string | null;
  /** False hides the filter (e.g. a picker the caller has no lookup permission for). Default true. */
  readonly visible?: boolean;
}

export interface ReportMetricVm {
  readonly label: string;
  readonly value: string;
  readonly detail?: string;
}

/** One cell. The row's name carries its code under it and opens its record; a status carries its tone. */
export interface ReportCellVm {
  readonly text: string;
  /** The row's number or code, shown small under its name. */
  readonly code?: string | null;
  /** Opens the record in the side window; without it the name is plain text. */
  readonly open?: () => void;
  /** Shows the words in a pill of this tone. */
  readonly tone?: PillVariant | null;
  /** The text is a document's number, so it is written from left to right. */
  readonly ltr?: boolean;
}

/** Where a table leads, under it: another report that says more. It is not part of the paper or the export. */
export interface ReportLinkVm {
  readonly label: string;
  readonly path: string;
  readonly query?: Readonly<Record<string, string>>;
}

export interface ReportTableVm {
  readonly title?: string;
  readonly columns: readonly TableColumn[];
  readonly rows: readonly unknown[];
  /** A cell; by default the text in `row[key]`. */
  readonly cell?: (row: unknown, key: string) => ReportCellVm;
  /** What a column orders its rows by. A table without it keeps plain titles. A paged report never uses it: the browser holds
   * one page of it, so only the server can sort it (`ReportQueryState.sortKeys`). */
  readonly sortValue?: (row: unknown, key: string) => SortValue;
  readonly footer?: Readonly<Record<string, string>>;
  readonly empty?: string;
  readonly link?: ReportLinkVm;
}

/** One part of a report that is many small ones («ملخص المطبخ»): its title, its figures, then its tables. */
export interface ReportSectionVm {
  readonly key: string;
  readonly title: string;
  readonly metrics?: readonly ReportMetricVm[];
  readonly notes?: readonly string[];
  readonly tables: readonly ReportTableVm[];
}

export interface ReportViewModel {
  /** The registry key (`data-report-view`). */
  readonly key: string;
  readonly title: string;
  readonly description: string;
  readonly filters: readonly ReportFilterVm[];
  /** Only from the API's own totals / summary — never a sum of the rows on screen. */
  readonly metrics?: readonly ReportMetricVm[];
  /** The report has metrics, also while they load: the rows that fit the window leave room for them. */
  readonly hasMetrics?: boolean;
  readonly tables: readonly ReportTableVm[];
  /** The report's parts, after `tables`. An empty table is one of its figures, so it never reads «لا توجد نتائج بهذه التصفية». */
  readonly sections?: readonly ReportSectionVm[];
  readonly notes?: readonly string[];
  /** A paged report's whole row count (shows `ams-pager`); absent for a report that is not paged. */
  readonly totalCount?: number;
  /** Default true: «طباعة» is offered. */
  readonly printable?: boolean;
}

/**
 * Every row of a paged report with the applied filters, for the paper: the same tables with all their rows, how many were
 * read and how many there are, or the message to show when the reading failed. `progress` is told after each page; false
 * means the rows are no longer wanted.
 */
export type ReadAllRows = (progress: (loaded: number, total: number) => boolean) => Promise<
  | { readonly tables: readonly ReportTableVm[]; readonly loaded: number; readonly total: number }
  | { readonly error: string }
>;

/** The sorted column, in the report's `table`-th table (from 0). */
export interface ReportSortVm extends TableSort {
  readonly table: number;
}

/**
 * The URL state of a report (`core/report/report-query.ts` `ReportQuery` satisfies it): the filters (`f.<param>` in the
 * query string) and the page. The shell reads and drives it; it never touches the router.
 */
export interface ReportQueryState {
  /** What the report on screen was asked for. */
  readonly applied: Signal<Readonly<Record<string, string>>>;
  /** What the fields show: `applied` under the changes on their way to the URL. */
  readonly values: Signal<Readonly<Record<string, string>>>;
  /** The filters whose applied value differs from their default. */
  readonly setParams: Signal<readonly string[]>;
  readonly page: Signal<number>;
  readonly pageSize: Signal<number>;
  /** True while the page holds as many rows as the window. */
  readonly fitting: Signal<boolean>;
  /** The rows the window holds, as `fit()` last said; null before that. */
  readonly fitSize: Signal<number | null>;
  /** The most rows the report's endpoint gives in one page. */
  readonly maxPageSize: Signal<number>;
  /** The shell's measure of the window. */
  fit(rows: number): void;
  /** A choice, applied at once. */
  set(param: string, value: string | null): void;
  /** A typed value, applied once the typing stops or on `flush()`. */
  type(param: string, value: string | null): void;
  flush(): void;
  /** Every filter back to its default. */
  reset(): void;
  changePage(event: { readonly page: number; readonly pageSize: number }): void;
  readonly sort: Signal<ReportSortVm | null>;
  /** A column's title was pressed: upwards first, then the other way; back to page 1. */
  sortBy(table: number, key: string): void;
  /** The columns the server sorts a paged report (its one table) by, over all its rows; null when it does not sort it, and its
   * titles stay plain. A report that is not paged is sorted here and names none. */
  readonly sortKeys: Signal<readonly string[] | null>;
  /** The sort parameter as the screen sends it; empty when nothing the server knows is asked for. */
  wireSort(): Readonly<Record<string, string>>;
  /** The address of this view, naming every filter (a default may differ for whoever opens it). */
  link(): string;
}
/** The required filters with no value (in `values`), in filter order. */
export function missingRequired(filters: readonly ReportFilterVm[], values: Readonly<Record<string, string>>): readonly ReportFilterVm[] {
  return filters.filter((f) => f.required && f.visible !== false && !values[f.param]);
}
