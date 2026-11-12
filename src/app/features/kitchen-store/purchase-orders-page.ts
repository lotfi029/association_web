import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { formatInstantCairo } from '@core/date/date';
import { number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import type { KitchenStoreOverview } from '@data/inventory/models/kitchen-store.model';
import type { PurchaseOrderSummary } from '@data/inventory/models/purchase-order.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { enumLabel } from '@util/enum-labels';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { PoStoreOption, PurchaseOrderDrawer } from './drawers/purchase-order-drawer';
import type { StoreSide } from './store-section';
import { safeHttpResource } from '@util/safe-resource';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'store', label: 'المخزن' },
  { key: 'kitchen', label: 'المطبخ' },
  { key: 'supplier', label: 'المورد' },
  { key: 'source', label: 'المصدر' },
  { key: 'progress', label: 'المستلم / المطلوب', numeric: true },
  { key: 'date', label: 'التاريخ' },
  { key: 'status', label: 'الحالة' },
];

const STATUS_FILTER: readonly FieldOption[] = [
  { value: '', label: 'كل الحالات' },
  { value: 'Draft', label: 'مسودة' },
  { value: 'Sent', label: 'أُرسل للمورد' },
  { value: 'PartiallyReceived', label: 'استُلم جزئيًا' },
  { value: 'Received', label: 'مستلم' },
  { value: 'ClosedShort', label: 'أُغلق بالمستلم' },
  { value: 'Cancelled', label: 'ملغي' },
];

/**
 * W5 (KS-W2 W8, prototype v3.5 `vKPosCtx`) — «أوامر الشراء», one page mounted twice from `app.routes.ts`: Inventory
 * (`/inventory/purchase-orders`, every PO in scope, `kind=All` — a PO list is not a stock list) and Kitchen
 * (`/kitchen/purchase-orders`, the header kitchen's). Columns number, store, kitchen, supplier, source (يدوي / فحص وجبة /
 * خطة إنتاج), received / ordered, date, status; a status filter; «أمر شراء يدوي» for a caller who may write to one of
 * the stores. The drawer (`?open=`) holds every action.
 */
@Component({
  selector: 'app-purchase-orders-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsPagedTable, AmsCellTemplateDirective, PurchaseOrderDrawer],
  templateUrl: './purchase-orders-page.html',
  styleUrl: './kitchen-store-page.scss',
})
export class PurchaseOrdersPage {
  private readonly route = inject(ActivatedRoute);
  private readonly scopeStore = inject(ScopeStore);
  private readonly permissions = inject(PermissionService);
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly columns = COLUMNS;
  protected readonly statusOptions = STATUS_FILTER;
  protected readonly docStatusPill = docStatusPill;
  protected readonly drawer = drawerParam();

  protected readonly side = toSignal(this.route.data.pipe(map((d) => (d['context'] as StoreSide) ?? 'kitchen')), {
    initialValue: 'kitchen' as StoreSide,
  });
  protected readonly status = signal('');
  private readonly kitchenId = computed(() => (this.side() === 'kitchen' ? this.scopeStore.selectedKitchenId() : null));

  protected readonly version = signal(0);
  protected readonly orders = safeHttpResource<readonly PurchaseOrderSummary[]>(() => {
    this.version();
    const params = new URLSearchParams({ kind: this.side() === 'kitchen' ? 'Kitchen' : 'All' });
    if (this.status()) params.set('status', this.status());
    if (this.kitchenId()) params.set('kitchenId', this.kitchenId()!);
    return `/api/inventory/purchase-orders?${params.toString()}`;
  });
  protected readonly rows = computed(() => [...(this.orders.value() ?? [])].sort((a, b) => b.number.localeCompare(a.number)));

  /** UIA-P: the API answers the whole list, so it pages here (search and filters first) — server paging later. */
  protected readonly paging = new PagingQuery(() => [this.side(), this.status(), this.kitchenId()], { ready: () => this.side() !== 'kitchen' || this.scopeStore.kitchenScopeLoaded(), total: (): number => this.rows().length });
  protected readonly pageRows = computed(() => clientPage(this.rows(), this.paging.page(), this.paging.pageSize()));
  /** Every store in scope (unfiltered): a PO opened by `?open=` may belong to any kitchen the caller sees. */
  protected readonly overview = safeHttpResource<KitchenStoreOverview>(() => {
    this.version();
    return '/api/inventory/kitchen-stores/overview';
  });

  /** Where a manual PO may go: kitchen stores this side operates, plus (Inventory) the operable main warehouses. */
  protected readonly storeOptions = computed<readonly PoStoreOption[]>(() => {
    const side = this.side();
    const kitchenId = this.kitchenId();
    const stores = (this.overview.value()?.stores ?? [])
      .filter((s) => s.isActive && (!kitchenId || s.kitchenId === kitchenId) && (side === 'kitchen' ? s.canOperateFromKitchen : s.canOperateFromInventory))
      .map((s) => ({ id: s.warehouseId, nameAr: s.nameAr }));
    if (side === 'kitchen' || !this.permissions.has(InventoryPermissions.PurchaseOrders.Manage)) return side === 'kitchen' ? stores : [];
    const main = this.scopeStore
      .warehouseScope()
      .warehouses.filter((w) => w.isActive && this.scopeStore.canOperateWarehouse(w.id))
      .map((w) => ({ id: w.id, nameAr: w.nameAr }));
    return [...main, ...stores];
  });

  protected readonly creating = signal(false);

  protected readonly rowId = (row: PurchaseOrderSummary) => row.id;
  protected readonly cellText = (row: PurchaseOrderSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'store':
        return row.warehouseNameAr ?? '—';
      case 'kitchen':
        return row.kitchenId ? (this.overview.value()?.stores.find((s) => s.kitchenId === row.kitchenId)?.kitchenNameAr ?? this.referenceStore.kitchens().get(row.kitchenId)?.nameAr ?? '—') : '—';
      case 'supplier':
        return row.supplierNameAr ?? 'لم يُحدد';
      case 'source':
        return enumLabel('purchaseOrderSource', row.source);
      case 'progress':
        return `${number(row.receivedQuantity)} / ${number(row.orderedQuantity)}`;
      case 'date':
        return formatInstantCairo(row.createdAtUtc);
      case 'status':
        return docStatusPill(row.status).label;
      default:
        return '';
    }
  };

  protected openNew(): void {
    this.drawer.close();
    this.creating.set(true);
  }

  protected onCreated(id: string): void {
    this.creating.set(false);
    this.drawer.open(id);
  }

  protected onClosed(): void {
    this.creating.set(false);
    this.drawer.close();
  }

  protected refresh(): void {
    this.version.update((v) => v + 1);
  }
}
