import { httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { money, number } from '@core/format/format';
import type { BatchListPage } from '@data/inventory/models/batch.model';
import type { StockListPage as StockPageResponse } from '@data/inventory/models/stock.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsTable, TableColumn } from '@ui/table/table';

const COLUMNS: readonly TableColumn[] = [
  { key: 'product', label: 'الصنف' },
  { key: 'warehouse', label: 'المخزن' },
  { key: 'batch', label: 'الدفعة' },
  { key: 'quantity', label: 'الكمية' },
  { key: 'supplier', label: 'المورد' },
  { key: 'unitValue', label: 'قيمة الوحدة' },
];

/** M5 — `/inventory/stock` (prototype `dStock`). Current stock per `(ProductId, WarehouseId,
 * BatchId)`, server-paged — N2's own minimal slice, no zero-quantity rows. */
@Component({
  selector: 'app-stock-list-page',
  imports: [AmsCard, AmsEmpty, AmsField, AmsTable],
  templateUrl: './stock-list.html',
  styleUrl: './stock-list.scss',
})
export class StockPage {
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly columns = COLUMNS;

  protected readonly warehouseId = signal('');
  protected readonly page = signal(0);
  protected readonly pageSize = 50;

  /** M9 F2/R2: initializes from, and follows, the header's own warehouse selection — a page-local
   * override (the `<select>` below) is still possible, but resets back to the header scope every
   * time that scope selection itself changes, matching every other scope-following list page. */
  constructor() {
    effect(() => {
      this.warehouseId.set(this.scopeStore.selectedWarehouseId() ?? '');
      this.page.set(0);
    });
  }

  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل المخازن' },
    ...[...this.referenceStore.activeWarehouses().values()].map((w) => ({ value: w.id, label: w.nameAr })),
  ]);

  protected readonly stock = httpResource<StockPageResponse>(() => {
    const params = new URLSearchParams({ page: String(this.page()), pageSize: String(this.pageSize) });
    if (this.warehouseId()) params.set('warehouseId', this.warehouseId());
    return `/api/inventory/stock?${params.toString()}`;
  });

  protected readonly items = computed(() => this.stock.value()?.items ?? []);
  protected readonly totalCount = computed(() => this.stock.value()?.totalCount ?? 0);
  protected readonly pageCount = computed(() => Math.max(1, Math.ceil(this.totalCount() / this.pageSize)));

  protected nextPage(): void {
    if (this.page() + 1 < this.pageCount()) this.page.update((p) => p + 1);
  }

  protected prevPage(): void {
    if (this.page() > 0) this.page.update((p) => p - 1);
  }

  /** Batches for the visible page's own warehouse(s), to resolve a batch number from `batchId` —
   * the stock endpoint returns the raw id only. */
  protected readonly batches = httpResource<BatchListPage>(() => {
    const params = new URLSearchParams({ pageSize: '200' });
    if (this.warehouseId()) params.set('warehouseId', this.warehouseId());
    return `/api/inventory/batches?${params.toString()}`;
  });
  protected batchNumber(batchId: string): string {
    const raw = this.batches.value()?.items.find((b) => b.batchId === batchId)?.batchNumber;
    if (raw === undefined) return '—';
    // `ProductBatch.UntrackedBatchNumber` — the server's own literal sentinel for an untracked
    // product's implicit (no real receipt batch) row.
    return raw === '(none)' ? 'بدون دفعة' : raw;
  }

  protected onWarehouseChange(value: string): void {
    this.warehouseId.set(value);
    this.page.set(0);
  }

  protected readonly rowId = (row: { productId: string; batchId: string }) => `${row.productId}:${row.batchId}`;
  protected readonly cellText = (row: StockPageResponse['items'][number], key: string): string => {
    switch (key) {
      case 'product':
        return this.referenceStore.products().get(row.productId)?.nameAr ?? row.productId;
      case 'warehouse':
        return this.referenceStore.warehouses().get(row.warehouseId)?.nameAr ?? '—';
      case 'batch':
        return this.batchNumber(row.batchId);
      case 'quantity':
        return number(row.quantity);
      case 'supplier':
        return row.supplierId ? (this.referenceStore.suppliers().get(row.supplierId)?.nameAr ?? '—') : '—';
      case 'unitValue':
        return money(row.unitValue);
      default:
        return '';
    }
  };
}
