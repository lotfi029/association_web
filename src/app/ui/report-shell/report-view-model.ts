import type { Signal, TemplateRef } from '@angular/core';
import type { FieldOption } from '@ui/field/field';
import type { TableColumn } from '@ui/table/table';

/**
 * UIA-R [W2]: what a report screen hands to `ams-report-shell` — types only. The shell lives in `ui/`, which may import
 * only `ui/` and `util/`, so these sit beside it (they name `FieldOption` / `TableColumn`); each feature keeps its own
 * adapter from its registry to these shapes.
 */

/** The editor a custom filter supplies (the finance sponsor / beneficiary pickers): the pending value and a setter. */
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
  /** The chip's text for a value («كل المخازن», «01/10/2026», a picked name). */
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

export interface ReportTableVm {
  readonly title?: string;
  readonly columns: readonly TableColumn[];
  readonly rows: readonly unknown[];
  /** A cell's text; by default `row[key]` (the finance views' rows are already text). */
  readonly cellText?: (row: unknown, key: string) => string;
  readonly footer?: Readonly<Record<string, string>>;
  readonly empty?: string;
}

export interface ReportViewModel {
  /** The registry key (`data-report-view`). */
  readonly key: string;
  readonly title: string;
  readonly description: string;
  readonly filters: readonly ReportFilterVm[];
  /** Only from the API's own totals / summary — never a sum of the rows on screen. */
  readonly metrics?: readonly ReportMetricVm[];
  readonly tables: readonly ReportTableVm[];
  readonly notes?: readonly string[];
  /** A paged report's whole row count (shows `ams-pager`); absent for a report that is not paged. */
  readonly totalCount?: number;
  /** Default true: «طباعة» is offered. */
  readonly printable?: boolean;
}

/**
 * The URL state of a report (`core/report/report-query.ts` `ReportQuery` satisfies it): the applied filters (`f.<param>`
 * in the query string), edits not yet applied, and the page. The shell reads and drives it; it never touches the router.
 */
export interface ReportQueryState {
  readonly applied: Signal<Readonly<Record<string, string>>>;
  readonly values: Signal<Readonly<Record<string, string>>>;
  readonly dirty: Signal<boolean>;
  readonly page: Signal<number>;
  readonly pageSize: Signal<number>;
  set(param: string, value: string | null): void;
  apply(): void;
  clear(param: string): void;
  changePage(event: { readonly page: number; readonly pageSize: number }): void;
}

/** The required filters with no value (in `values`), in filter order. */
export function missingRequired(filters: readonly ReportFilterVm[], values: Readonly<Record<string, string>>): readonly ReportFilterVm[] {
  return filters.filter((f) => f.required && f.visible !== false && !values[f.param]);
}
