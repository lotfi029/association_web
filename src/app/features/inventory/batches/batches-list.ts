import { formatDateOnly } from '@core/date/date';
import { httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { money } from '@core/format/format';
import type { BatchListPage, BatchListRow } from '@data/inventory/models/batch.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsTable, TableColumn } from '@ui/table/table';
import { BatchTraceDrawer } from './batch-trace-drawer';

const COLUMNS: readonly TableColumn[] = [
  { key: 'batchNumber', label: 'رقم الدفعة' },
  { key: 'product', label: 'الصنف' },
  { key: 'expiryDate', label: 'تاريخ الانتهاء' },
  { key: 'supplier', label: 'المورد' },
  { key: 'unitValue', label: 'قيمة الوحدة' },
];

/** M5 — `/inventory/batches` (prototype `dBatch`). Scoped through the `StockTransactions` ledger,
 * not current `Stock` rows — a depleted batch still appears (INV-FIX-5/H6). */
@Component({
  selector: 'app-batches-list-page',
  imports: [AmsCard, AmsEmpty, AmsField, AmsTable, BatchTraceDrawer],
  templateUrl: './batches-list.html',
  styleUrl: './batches-list.scss',
})
export class BatchesListPage {
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly columns = COLUMNS;

  protected readonly warehouseId = signal('');
  protected readonly page = signal(0);
  protected readonly pageSize = 50;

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

  protected readonly batches = httpResource<BatchListPage>(() => {
    const params = new URLSearchParams({ page: String(this.page()), pageSize: String(this.pageSize) });
    if (this.warehouseId()) params.set('warehouseId', this.warehouseId());
    return `/api/inventory/batches?${params.toString()}`;
  });

  protected readonly items = computed(() => this.batches.value()?.items ?? []);
  protected readonly totalCount = computed(() => this.batches.value()?.totalCount ?? 0);
  protected readonly pageCount = computed(() => Math.max(1, Math.ceil(this.totalCount() / this.pageSize)));

  protected nextPage(): void {
    if (this.page() + 1 < this.pageCount()) this.page.update((p) => p + 1);
  }

  protected prevPage(): void {
    if (this.page() > 0) this.page.update((p) => p - 1);
  }

  protected onWarehouseChange(value: string): void {
    this.warehouseId.set(value);
    this.page.set(0);
  }

  /** D4 (artboard InvStock): a row opens «مسار الدفعة». */
  protected readonly traced = signal<BatchListRow | null>(null);

  protected readonly rowId = (row: BatchListPage['items'][number]) => row.batchId;
  protected readonly cellText = (row: BatchListPage['items'][number], key: string): string => {
    switch (key) {
      case 'batchNumber':
        // `ProductBatch.UntrackedBatchNumber` — the server's own literal sentinel for an untracked
        // product's implicit (no real receipt batch) row.
        return row.batchNumber === '(none)' ? 'بدون دفعة' : row.batchNumber;
      case 'product':
        return this.referenceStore.products().get(row.productId)?.nameAr ?? '—'; // R1: never the id (D8)
      case 'expiryDate':
        return formatDateOnly(row.expiryDate);
      case 'supplier':
        return row.supplierId ? (this.referenceStore.suppliers().get(row.supplierId)?.nameAr ?? '—') : '—';
      case 'unitValue':
        return money(row.unitValue);
      default:
        return '';
    }
  };
}
