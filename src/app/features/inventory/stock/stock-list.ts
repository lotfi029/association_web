import { httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { money, number } from '@core/format/format';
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

  /** W1 (M9.5 G7): batch numbers come from `ReferenceStore.batchLabel()`, which pages through
   * `/api/inventory/batches` (200 at a time) until every batch of the warehouse is known — the old single 200-row
   * read left later batches as «—». `(none)` (an untracked product's implicit batch) reads «بدون دفعة». */
  protected batchNumber(batchId: string): string {
    return this.referenceStore.batchLabel(this.warehouseId() || null, batchId);
  }

  protected onWarehouseChange(value: string): void {
    this.warehouseId.set(value);
    this.page.set(0);
  }

  /** W1 (G7): a batch can sit in several warehouses (the «كل المخازن» view) — the warehouse is part of the key. */
  protected readonly rowId = (row: { productId: string; batchId: string; warehouseId: string }) =>
    `${row.warehouseId}:${row.productId}:${row.batchId}`;
  protected readonly cellText = (row: StockPageResponse['items'][number], key: string): string => {
    switch (key) {
      case 'product':
        return this.referenceStore.products().get(row.productId)?.nameAr ?? '—'; // R1: never the id (D8)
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
