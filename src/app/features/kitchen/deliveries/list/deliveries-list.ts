import { Component, computed, inject } from '@angular/core';
import { drawerParam } from '@core/router/drawer-param';
import type { KitchenDeliverySummary } from '@data/kitchen/models/kitchen-delivery.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { useResolvedNames } from '@data/reference/use-resolved-names';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { PagingQuery } from '@core/paging/paging-query';
import { totalCount } from '@util/server-paging';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { DeliveryDrawer } from '../drawer/delivery-drawer';
import { safeHttpResource } from '@util/safe-resource';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'sourceIssueNumber', label: 'رقم إذن الصرف المصدر' },
  { key: 'kitchen', label: 'المطبخ' },
  { key: 'warehouse', label: 'المخزن' },
  { key: 'status', label: 'الحالة' },
];

/** M6 — `/kitchen/deliveries` (prototype `vKdel`, K6). Read + receive only — these documents are
 * created automatically by Inventory's own confirmed kitchen issue (M5). No create form here on
 * purpose, matching Inventory's own `kitchen-returns` screen's identical shape. */
@Component({
  selector: 'app-deliveries-list-page',
  imports: [AmsCard, AmsEmpty, AmsPill, AmsCellTemplateDirective, AmsPagedTable, DeliveryDrawer],
  templateUrl: './deliveries-list.html',
  styleUrl: './deliveries-list.scss',
})
export class DeliveriesListPage {
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly columns = COLUMNS;
  protected readonly drawer = drawerParam();
  protected readonly docStatusPill = docStatusPill;

  /** API RV6 (INV-F7, KIT-M3): server paging; back to page 1 when the header kitchen changes. */
  protected readonly paging = new PagingQuery(() => this.scopeStore.selectedKitchenId(), { ready: () => this.scopeStore.kitchenScopeLoaded(), total: (): number => this.total() });
  protected readonly deliveries = safeHttpResource<readonly KitchenDeliverySummary[]>(() => {
    const kitchenId = this.scopeStore.selectedKitchenId();
    return { url: '/api/kitchen-deliveries', params: { ...(kitchenId ? { kitchenId } : {}), ...this.paging.params() } };
  });
  protected readonly items = computed(() => this.deliveries.value() ?? []);
  protected readonly total = computed(() => totalCount(this.deliveries.headers(), this.items().length));

  constructor() {
    useResolvedNames(
      computed(() => [...new Set(this.items().map((r) => r.warehouseId))]),
      'warehouse',
    );
  }

  protected readonly rowId = (row: KitchenDeliverySummary) => row.id;
  protected readonly cellText = (row: KitchenDeliverySummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'sourceIssueNumber':
        return row.sourceIssueNumber;
      case 'kitchen':
        return this.referenceStore.kitchens().get(row.kitchenId)?.nameAr ?? '—';
      case 'warehouse':
        return this.referenceStore.warehouses().get(row.warehouseId)?.nameAr ?? '—';
      case 'status':
        return docStatusPill(row.status).label;
      default:
        return '';
    }
  };

  protected onDeliverySaved(): void {
    this.deliveries.reload();
  }
}
