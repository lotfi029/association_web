import { httpResource } from '@angular/common/http';
import { Component, computed, effect, inject } from '@angular/core';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { drawerParam } from '@core/router/drawer-param';
import type { KitchenReturnReceiptSummary } from '@data/inventory/models/kitchen-return-receipt.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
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
  imports: [AmsCard, AmsEmpty, AmsPill, AmsCellTemplateDirective, AmsTable, KitchenReturnReceiptDrawer],
  templateUrl: './kitchen-returns-list.html',
  styleUrl: './kitchen-returns-list.scss',
})
export class KitchenReturnsListPage {
  private readonly navBadge = inject(NavBadgeService);
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly columns = COLUMNS;
  protected readonly drawer = drawerParam();
  protected readonly docStatusPill = docStatusPill;

  protected readonly receipts = httpResource<readonly KitchenReturnReceiptSummary[]>(() => {
    const warehouseId = this.scopeStore.selectedWarehouseId();
    return warehouseId ? `/api/inventory/kitchen-return-receipts?warehouseId=${warehouseId}` : '/api/inventory/kitchen-return-receipts';
  });
  protected readonly items = computed(() => this.receipts.value() ?? []);

  /** Sidebar 'pendKrr' badge — see `ReceiptsListPage`'s own identical comment. */
  constructor() {
    effect(() => this.navBadge.setCount('pendKrr', this.items().filter((r) => r.status === 'Pending').length));
  }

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
