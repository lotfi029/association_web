import { PagingQuery } from '@core/paging/paging-query';
import { AmsPager } from '@ui/pager/pager';
import { formatDateOnly } from '@core/date/date';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { money } from '@core/format/format';
import type { BatchListPage, BatchListRow } from '@data/inventory/models/batch.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsTable, TableColumn } from '@ui/table/table';
import { BatchTraceDrawer } from './batch-trace-drawer';
import { safeHttpResource } from '@util/safe-resource';

const COLUMNS: readonly TableColumn[] = [
  { key: 'batchNumber', label: 'رقم الدفعة' },
  { key: 'product', label: 'الصنف' },
  { key: 'unit', label: 'الوحدة' },
  { key: 'expiryDate', label: 'تاريخ الانتهاء' },
  { key: 'supplier', label: 'المورد' },
  { key: 'unitValue', label: 'قيمة الوحدة' },
];

/** M5 — `/inventory/batches` (prototype `dBatch`). Scoped through the `StockTransactions` ledger,
 * not current `Stock` rows — a depleted batch still appears (INV-FIX-5/H6). */
@Component({
  selector: 'app-batches-list-page',
  imports: [AmsCard, AmsEmpty, AmsField, AmsPager, AmsTable, BatchTraceDrawer],
  templateUrl: './batches-list.html',
  styleUrl: './batches-list.scss',
})
export class BatchesListPage {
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

  protected readonly batches = safeHttpResource<BatchListPage>(() => {
    const params = new URLSearchParams(this.paging.params());
    if (this.warehouseId()) params.set('warehouseId', this.warehouseId());
    return `/api/inventory/batches?${params.toString()}`;
  });

  protected readonly items = computed(() => this.batches.value()?.items ?? []);
  protected readonly totalCount = computed(() => this.batches.value()?.totalCount ?? 0);

  protected onWarehouseChange(value: string): void {
    this.warehouseId.set(value);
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
      case 'unit':
        return (row.unitOfMeasureId && this.referenceStore.units().get(row.unitOfMeasureId)?.nameAr) || '—';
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
