import { Component, contentChildren, input, model, output } from '@angular/core';
import { AmsPager, PAGER_SIZE_OPTIONS } from '@ui/pager/pager';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';

/**
 * M0. Server-paged wrapper around `ams-table` — plan §3.5's "Server paging (`page`, `pageSize`,
 * `totalCount` inputs) and page-size choice. It wraps `ams-table`." Unlike `ams-table` itself
 * (which paginates nothing — it just renders whatever `rows` it's given), this component owns no
 * data: `page`/`pageSize` are the caller's own state (typically synced to query params by the
 * feature), and `pageChanged` is the only way this component ever changes them — it never fetches
 * anything itself (`ui` may not import `data`, per the ESLint boundary G1 set up).
 *
 * The caller's `amsCellTemplate` directives are collected here (`contentChildren`) and handed to the wrapped
 * `ams-table` through `forwardedTemplates` — W12 fix: re-projecting them through `<ng-content>` doesn't work, since
 * `ams-table`'s own content query never sees templates declared in the wrapper's caller (custom cells rendered as
 * plain `cellText`). UIA-P: the bar under the table is `ams-pager`.
 */
@Component({
  selector: 'ams-paged-table',
  imports: [AmsTable, AmsPager],
  template: `
    <ams-table
      [columns]="columns()"
      [rows]="rows()"
      [rowId]="rowId()"
      [cellText]="cellText()"
      [selectable]="selectable()"
      [selectedIds]="selectedIds()"
      (selectedIdsChange)="selectedIds.set($event)"
      [forwardedTemplates]="cellTemplateDirs()"
      [interactiveRows]="interactiveRows()"
      [stack]="stack()"
      [label]="label()"
      [customizable]="customizable()"
      (rowClicked)="rowClicked.emit($event)"
    >
      <ng-content select="[amsTableToolbar]" ngProjectAs="[amsTableToolbar]" />
      <ng-content select="[amsTableBulkActions]" ngProjectAs="[amsTableBulkActions]" />
      <ng-content select="[amsTableEmpty]" ngProjectAs="[amsTableEmpty]" />
    </ams-table>

    <ams-pager
      [page]="page()"
      [pageSize]="pageSize()"
      [totalCount]="totalCount()"
      [pageSizeOptions]="pageSizeOptions()"
      [fitSize]="fitSize()"
      [fitting]="fitting()"
      (pageChanged)="pageChanged.emit($event)"
    />
  `,
  host: { style: 'display: block' },
})
export class AmsPagedTable<T> {
  readonly columns = input.required<readonly TableColumn[]>();
  readonly rows = input.required<readonly T[]>();
  readonly rowId = input.required<(row: T) => string>();
  readonly cellText = input.required<(row: T, key: string) => string>();
  readonly selectable = input(false);
  readonly selectedIds = model<ReadonlySet<string>>(new Set());
  readonly rowClicked = output<T>();
  /** C-6: forwarded to `ams-table` — false where the host binds no `(rowClicked)`. */
  readonly interactiveRows = input(true);
  /** RD2 (U1): forwarded to `ams-table` - the stacked card mode with per-column `stackRole` / `hideAt`. */
  readonly stack = input(false);
  readonly label = input('جدول البيانات');
  readonly customizable = input(true);
  protected readonly cellTemplateDirs = contentChildren<AmsCellTemplateDirective<T>>(AmsCellTemplateDirective);

  readonly page = input.required<number>();
  readonly pageSize = input.required<number>();
  readonly totalCount = input.required<number>();
  readonly pageSizeOptions = input<readonly number[]>(PAGER_SIZE_OPTIONS);
  /** BEN-A: forwarded to `ams-pager` (fit-to-screen size). */
  readonly fitSize = input<number | null>(null);
  readonly fitting = input(false);
  readonly pageChanged = output<{ readonly page: number; readonly pageSize: number }>();
}
