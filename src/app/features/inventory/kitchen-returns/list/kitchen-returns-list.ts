import { httpResource } from '@angular/common/http';
import { Component, computed, inject } from '@angular/core';
import { drawerParam } from '@core/router/drawer-param';
import type { KitchenReturnReceiptSummary } from '@data/inventory/models/kitchen-return-receipt.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { PagingQuery } from '@core/paging/paging-query';
import { totalCount } from '@util/server-paging';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { KitchenReturnReceiptDrawer } from '../drawer/kitchen-return-receipt-drawer';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'sourceReturnNumber', label: 'رقم المرتجع المصدر' },
  { key: 'warehouse', label: 'المخزن' },
  { key: 'kitchen', label: 'المطبخ' },
  { key: 'status', label: 'الحالة' },
];

/** M5 — `/inventory/kitchen-returns` (prototype `dKret`, K6b). Read + receive only — these receipts
 * are created automatically by Kitchen's own confirmed material return (M6's own screen), not by
 * this page. No create form exists here on purpose. */
@Component({
  selector: 'app-kitchen-returns-list-page',
  imports: [AmsCard, AmsEmpty, AmsPill, AmsCellTemplateDirective, AmsPagedTable, KitchenReturnReceiptDrawer],
  templateUrl: './kitchen-returns-list.html',
  styleUrl: './kitchen-returns-list.scss',
})
export class KitchenReturnsListPage {
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly columns = COLUMNS;
  protected readonly drawer = drawerParam();
  protected readonly docStatusPill = docStatusPill;

  /** API RV6 (INV-F7, KIT-M3): server paging; back to page 1 when the header warehouse changes. */
  protected readonly paging = new PagingQuery(() => this.scopeStore.selectedWarehouseId(), { ready: () => this.scopeStore.warehouseScopeLoaded(), total: (): number => this.total() });
  protected readonly receipts = httpResource<readonly KitchenReturnReceiptSummary[]>(() => {
    const warehouseId = this.scopeStore.selectedWarehouseId();
    return { url: '/api/inventory/kitchen-return-receipts', params: { ...(warehouseId ? { warehouseId } : {}), ...this.paging.params() } };
  });
  protected readonly items = computed(() => this.receipts.value() ?? []);
  protected readonly total = computed(() => totalCount(this.receipts.headers(), this.items().length));

  protected readonly rowId = (row: KitchenReturnReceiptSummary) => row.id;
  protected readonly cellText = (row: KitchenReturnReceiptSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'sourceReturnNumber':
        return row.sourceReturnNumber;
      case 'warehouse':
        return this.referenceStore.warehouses().get(row.warehouseId)?.nameAr ?? '—';
      case 'kitchen':
        return this.referenceStore.kitchens().get(row.kitchenId)?.nameAr ?? '—';
      case 'status':
        return docStatusPill(row.status).label;
      default:
        return '';
    }
  };

  protected onReceiptSaved(): void {
    this.receipts.reload();
  }
}
