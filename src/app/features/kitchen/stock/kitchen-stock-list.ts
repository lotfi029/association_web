import { httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { number } from '@core/format/format';
import type { KitchenStockItem } from '@data/kitchen/models/kitchen-stock.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';

const COLUMNS: readonly TableColumn[] = [
  { key: 'product', label: 'الصنف' },
  { key: 'batch', label: 'الدفعة' },
  { key: 'expiryDate', label: 'تاريخ الانتهاء' },
  { key: 'quantity', label: 'الكمية' },
  { key: 'warehouse', label: 'مصدر المخزن' },
  { key: 'isExpired', label: 'الحالة' },
];

/** M6 — `/kitchen/stock` (prototype `vKstock`, K2). Unpaged (K2's own minimal slice — the full
 * surface with paging is K10, M8's job). Shows an `IsExpired` pill per the plan's own spec. */
@Component({
  selector: 'app-kitchen-stock-list-page',
  imports: [AmsCard, AmsEmpty, AmsField, AmsPill, AmsCellTemplateDirective, AmsTable],
  templateUrl: './kitchen-stock-list.html',
  styleUrl: './kitchen-stock-list.scss',
})
export class KitchenStockListPage {
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly columns = COLUMNS;
  protected readonly number = number;

  protected readonly kitchenId = signal('');

  protected readonly kitchenOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل المطابخ' },
    ...[...this.referenceStore.activeKitchens().values()].map((k) => ({ value: k.id, label: k.nameAr })),
  ]);

  protected readonly stock = httpResource<readonly KitchenStockItem[]>(() => {
    const params = new URLSearchParams();
    if (this.kitchenId()) params.set('kitchenId', this.kitchenId());
    const qs = params.toString();
    return qs ? `/api/kitchen/stock?${qs}` : '/api/kitchen/stock';
  });
  protected readonly items = computed(() => this.stock.value() ?? []);

  protected onKitchenChange(value: string): void {
    this.kitchenId.set(value);
  }

  protected readonly rowId = (row: KitchenStockItem) => `${row.kitchenId}:${row.productId}:${row.sourceBatchId}`;
  protected readonly cellText = (row: KitchenStockItem, key: string): string => {
    switch (key) {
      case 'product':
        return this.referenceStore.products().get(row.productId)?.nameAr ?? row.productId;
      case 'batch':
        // `ProductBatch.UntrackedBatchNumber` — the server's own literal sentinel, same as
        // Inventory's Stock/Batches screens (M5) — defensive here too in case it ever surfaces.
        return !row.batchNumber || row.batchNumber === '(none)' ? 'بدون دفعة' : row.batchNumber;
      case 'expiryDate':
        return row.expiryDate ?? '—';
      case 'quantity':
        return number(row.quantity);
      case 'warehouse':
        return this.referenceStore.warehouses().get(row.warehouseId)?.nameAr ?? '—';
      default:
        return '';
    }
  };
}
