import { Component, computed, effect, inject, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { formatDateOnly } from '@core/date/date';
import { number as formatNumber } from '@core/format/format';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import type { StockEntryPage, StockEntrySummary } from '@data/inventory/models/stock-entry.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { safeHttpResource } from '@util/safe-resource';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم', stackRole: 'main' },
  { key: 'kitchen', label: 'المطبخ', stackRole: 'wide' },
  { key: 'warehouse', label: 'المخزن المستلِم', hideAt: 'phone' },
  { key: 'postingDate', label: 'التاريخ' },
  { key: 'lineCount', label: 'السطور', numeric: true, hideAt: 'tablet' },
  { key: 'totalQuantity', label: 'إجمالي الكمية', numeric: true },
  { key: 'action', label: '', stackRole: 'end' },
];

/**
 * INV2-S8 — «مرتجعات المطبخ» (`/inventory/kitchen-requests?tab=returns`): the kitchen returns waiting to be received —
 * the Draft `KitchenReturn` stock entries the system created from a kitchen's material return (API S4). The header
 * warehouse narrows it. «استلام» opens the entry's own page with its receive dialog (`?receive=1`, one dialog, never a
 * copy), shown with `Inventory.StockEntries.Receive` or `Kitchen.Store.Operate` (the receive route's gate; the entry's
 * own `allowedActions` decides on its page).
 */
@Component({
  selector: 'app-kitchen-returns-waiting-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsPagedTable, AmsCellTemplateDirective],
  templateUrl: './kitchen-returns-waiting.html',
  styleUrl: './kitchen-returns-waiting.scss',
})
export class KitchenReturnsWaitingPage {
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);
  private readonly scope = inject(ScopeStore);
  protected readonly columns = COLUMNS;

  protected readonly canReceive = computed(() => this.permissions.has('Inventory.StockEntries.Receive') || this.permissions.has('Kitchen.Store.Operate'));

  protected readonly paging = new PagingQuery(() => this.scope.selectedWarehouseId(), {
    firstPage: 1,
    ready: () => this.scope.warehouseScopeLoaded(),
    total: (): number => this.total(),
  });

  protected readonly entries = safeHttpResource<StockEntryPage>(() => {
    if (!this.scope.warehouseScopeLoaded()) return undefined;
    const warehouseId = this.scope.selectedWarehouseId();
    return {
      url: '/api/inventory/stock-entries',
      params: { purpose: 'KitchenReturn', status: 'Draft', ...(warehouseId ? { warehouseId } : {}), ...this.paging.params() },
    };
  });
  protected readonly items = computed(() => (this.entries.hasValue() ? this.entries.value().items : []));
  protected readonly total = computed(() => (this.entries.hasValue() ? this.entries.value().totalCount : 0));

  constructor() {
    effect(() => {
      const ids = this.items()
        .map((e) => e.targetWarehouseId)
        .filter((id): id is string => !!id);
      if (ids.length) untracked(() => this.reference.resolveWarehouses([...new Set(ids)]));
    });
  }

  protected readonly rowId = (row: StockEntrySummary) => row.id;

  protected readonly cellText = (row: StockEntrySummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'kitchen':
        return row.partyNameAr ?? (row.kitchenId ? (this.reference.kitchens().get(row.kitchenId)?.nameAr ?? '—') : '—');
      case 'warehouse':
        return row.targetWarehouseId ? (this.reference.warehouses().get(row.targetWarehouseId)?.nameAr ?? '—') : '—';
      case 'postingDate':
        return formatDateOnly(row.postingDate);
      case 'lineCount':
        return formatNumber(row.lineCount);
      case 'totalQuantity':
        return formatNumber(row.totalQuantity);
      default:
        return '';
    }
  };

  protected open(row: StockEntrySummary): void {
    void this.router.navigate(['/inventory/stock-entries', row.id]);
  }

  protected receive(row: StockEntrySummary, event: Event): void {
    event.stopPropagation();
    void this.router.navigate(['/inventory/stock-entries', row.id], { queryParams: { receive: '1' } });
  }
}
