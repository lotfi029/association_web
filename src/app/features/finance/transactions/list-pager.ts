import { Component, computed, input, output } from '@angular/core';
import { AmsButton } from '@ui/button/button';

/**
 * W9: the server-paging bar under an `ams-table` (page, size, `totalCount`). Not `ams-paged-table`: its `<ng-content>`
 * does not carry the caller's `amsCellTemplate`s through to the inner `ams-table` (content queries do not see re-projected
 * templates — checked live in W9, every custom cell rendered as plain text), and this screen needs its pill and button
 * cells. Reported for W12 (`ui/paged-table`).
 */
@Component({
  selector: 'app-list-pager',
  imports: [AmsButton],
  template: `
    <div class="pager" data-testid="list-pager">
      <label class="pager__size">
        عدد الصفوف
        <select (change)="onSize($event)">
          @for (size of sizes; track size) {
            <option [value]="size" [selected]="size === pageSize()">{{ size }}</option>
          }
        </select>
      </label>
      <span class="pager__summary">{{ summary() }}</span>
      <div class="pager__nav">
        <ams-button variant="ghost" size="sm" [disabled]="page() <= 1" (click)="go(page() - 1)">السابق</ams-button>
        <span class="num">{{ page() }} / {{ pages() }}</span>
        <ams-button variant="ghost" size="sm" [disabled]="page() >= pages()" (click)="go(page() + 1)">التالي</ams-button>
      </div>
    </div>
  `,
  styles: `
    .pager {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--s3);
      padding: var(--s3) var(--s4);
      border-top: 1px solid var(--border);
      font-size: 13px;
      color: var(--text-2);
    }
    .pager__size {
      display: flex;
      align-items: center;
      gap: var(--s2);
    }
    .pager__size select {
      height: 32px;
      border: 1px solid var(--border-2);
      border-radius: var(--r-input);
      background: var(--surface);
      color: var(--text);
      font: inherit;
    }
    .pager__summary {
      margin-inline-end: auto;
    }
    .pager__nav {
      display: flex;
      align-items: center;
      gap: var(--s2);
    }
  `,
})
export class ListPager {
  readonly page = input.required<number>();
  readonly pageSize = input.required<number>();
  readonly totalCount = input.required<number>();
  readonly pageChanged = output<{ readonly page: number; readonly pageSize: number }>();
  protected readonly sizes = [20, 50, 100] as const;

  protected readonly pages = computed(() => Math.max(1, Math.ceil(this.totalCount() / Math.max(1, this.pageSize()))));
  protected readonly summary = computed(() => {
    const total = this.totalCount();
    if (total === 0) return 'لا توجد نتائج';
    const start = (this.page() - 1) * this.pageSize() + 1;
    return `عرض ${start}–${Math.min(total, this.page() * this.pageSize())} من ${total}`;
  });

  protected go(page: number): void {
    const next = Math.min(Math.max(1, page), this.pages());
    if (next !== this.page()) this.pageChanged.emit({ page: next, pageSize: this.pageSize() });
  }

  protected onSize(event: Event): void {
    this.pageChanged.emit({ page: 1, pageSize: Number((event.target as HTMLSelectElement).value) });
  }
}
