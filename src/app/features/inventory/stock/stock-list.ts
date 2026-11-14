import { PagingQuery } from '@core/paging/paging-query';
import { AmsPager } from '@ui/pager/pager';
import { Component, computed, inject, linkedSignal } from '@angular/core';
import { money, number } from '@core/format/format';
import type { StockListPage as StockPageResponse } from '@data/inventory/models/stock.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsTable, TableColumn } from '@ui/table/table';
import { safeHttpResource } from '@util/safe-resource';

const COLUMNS: readonly TableColumn[] = [
  { key: 'product', label: 'الصنف' },
  { key: 'warehouse', label: 'المخزن' },
  { key: 'batch', label: 'الدفعة' },
  { key: 'quantity', label: 'الكمية' },
  { key: 'unit', label: 'الوحدة' },
  { key: 'supplier', label: 'المورد' },
  { key: 'unitValue', label: 'قيمة الوحدة' },
];

/** M5 — `/inventory/stock` (prototype `dStock`). Current stock per `(ProductId, WarehouseId,
 * BatchId)`, server-paged — N2's own minimal slice, no zero-quantity rows. */
@Component({
  selector: 'app-stock-list-page',
  imports: [AmsCard, AmsEmpty, AmsField, AmsPager, AmsTable],
  templateUrl: './stock-list.html',
  styleUrl: './stock-list.scss',
})
export class StockPage {
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly columns = COLUMNS;

  /** Follows the header warehouse; the select below overrides it until the header changes again. */
  protected readonly warehouseId = linkedSignal(() => this.scopeStore.selectedWarehouseId() ?? '');

  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل المخازن' },
    ...[...this.referenceStore.activeWarehouses().values()].map((w) => ({ value: w.id, label: w.nameAr })),
  ]);

  /** UIA-P: 1-based in the URL (`page`, `pageSize`), 0-based on the wire; a filter change goes back to page 1. */
  protected readonly paging = new PagingQuery(() => [this.warehouseId()], { ready: () => this.scopeStore.warehouseScopeLoaded(), total: (): number => this.totalCount() });

  protected readonly stock = safeHttpResource<StockPageResponse>(() => {
    const params = new URLSearchParams(this.paging.params());
    if (this.warehouseId()) params.set('warehouseId', this.warehouseId());
    return `/api/inventory/stock?${params.toString()}`;
  });

  protected readonly items = computed(() => this.stock.value()?.items ?? []);
  protected readonly totalCount = computed(() => this.stock.value()?.totalCount ?? 0);

  /** W1 (M9.5 G7): batch numbers come from `ReferenceStore.batchLabel()`, which pages through
   * `/api/inventory/batches` (200 at a time) until every batch of the warehouse is known — the old single 200-row
   * read left later batches as «—». `(none)` (an untracked product's implicit batch) reads «بدون دفعة». */
  protected batchNumber(batchId: string): string {
    // INV3-W1: V3 has no batches (this INV2 screen is replaced in W5).
    void batchId;
    return '—';
  }

  protected onWarehouseChange(value: string): void {
    this.warehouseId.set(value);
  }

  /** W1 (G7): a batch can sit in several warehouses (the «كل المخازن» view) — the warehouse is part of the key. */
  protected readonly rowId = (row: { productId: string; batchId: string; warehouseId: string }) =>
    `${row.warehouseId}:${row.productId}:${row.batchId}`;
  protected readonly cellText = (row: StockPageResponse['items'][number], key: string): string => {
    switch (key) {
      case 'product':
        return this.referenceStore.items().get(row.productId)?.nameAr ?? '—'; // R1: never the id (D8)
      case 'warehouse':
        return this.referenceStore.warehouses().get(row.warehouseId)?.nameAr ?? '—';
      case 'batch':
        return this.batchNumber(row.batchId);
      case 'quantity':
        return number(row.quantity);
      case 'unit':
        return (row.unitOfMeasureId && this.referenceStore.units().get(row.unitOfMeasureId)?.nameAr) || '—';
      case 'supplier':
        return row.supplierId ? (this.referenceStore.suppliers().get(row.supplierId)?.nameAr ?? '—') : '—';
      case 'unitValue':
        return money(row.unitValue);
      default:
        return '';
    }
  };
}
