import { Component, computed, contentChildren, input, model, output } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsIcon } from '@ui/icon/icon';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';

const DEFAULT_PAGE_SIZE_OPTIONS = [20, 50, 100] as const;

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
 * plain `cellText`).
 */
@Component({
  selector: 'ams-paged-table',
  imports: [AmsTable, AmsButton, AmsIcon],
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
      (rowClicked)="rowClicked.emit($event)"
    />

    <div class="ams-paged-table__bar">
      <label class="ams-paged-table__size">
        عدد الصفوف
        <select (change)="onPageSizeChange($event)">
          @for (size of pageSizeOptions(); track size) {
            <option [value]="size" [selected]="size === pageSize()">{{ size }}</option>
          }
        </select>
      </label>

      <span class="ams-paged-table__summary">{{ summary() }}</span>

      <div class="ams-paged-table__nav">
        <ams-button variant="ghost" size="sm" [icon]="true" [disabled]="page() <= 1" (click)="goTo(page() - 1)" aria-label="الصفحة السابقة">
          <ams-icon name="chevronL" />
        </ams-button>
        <span class="ams-paged-table__page">{{ page() }} / {{ totalPages() }}</span>
        <ams-button
          variant="ghost"
          size="sm"
          [icon]="true"
          [disabled]="page() >= totalPages()"
          (click)="goTo(page() + 1)"
          aria-label="الصفحة التالية"
        >
          <ams-icon name="chevronR" />
        </ams-button>
      </div>
    </div>
  `,
  styleUrl: './paged-table.scss',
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
  protected readonly cellTemplateDirs = contentChildren<AmsCellTemplateDirective<T>>(AmsCellTemplateDirective);

  readonly page = input.required<number>();
  readonly pageSize = input.required<number>();
  readonly totalCount = input.required<number>();
  readonly pageSizeOptions = input<readonly number[]>(DEFAULT_PAGE_SIZE_OPTIONS);
  readonly pageChanged = output<{ readonly page: number; readonly pageSize: number }>();

  protected readonly totalPages = computed(() => Math.max(1, Math.ceil(this.totalCount() / Math.max(1, this.pageSize()))));

  protected readonly summary = computed(() => {
    const total = this.totalCount();
    if (total === 0) return 'لا توجد نتائج';
    const start = (this.page() - 1) * this.pageSize() + 1;
    const end = Math.min(total, this.page() * this.pageSize());
    return `عرض ${start}–${end} من ${total}`;
  });

  protected goTo(page: number): void {
    const clamped = Math.min(Math.max(1, page), this.totalPages());
    if (clamped === this.page()) return;
    this.pageChanged.emit({ page: clamped, pageSize: this.pageSize() });
  }

  protected onPageSizeChange(event: Event): void {
    const size = Number((event.target as HTMLSelectElement).value);
    this.pageChanged.emit({ page: 1, pageSize: size });
  }
}
