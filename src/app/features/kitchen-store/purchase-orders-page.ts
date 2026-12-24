import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import type { KitchenWarehouseItem, MaterialRequestSummary } from '@data/kitchen/models/kv2.model';
import { AmsDate } from '@ui/date/date';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { formatInstantCairo } from '@core/date/date';
import { number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import type { PurchaseOrderSummary } from '@data/inventory/models/purchase-order.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { purchaseOrderSourceLabel } from './store-side';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { PoStoreOption, PurchaseOrderDrawer } from './drawers/purchase-order-drawer';
import type { StoreSide } from './store-side';
import { safeHttpResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'store', label: 'المخزن' },
  { key: 'kitchen', label: 'للمطبخ' },
  { key: 'supplier', label: 'المورد' },
  { key: 'source', label: 'المصدر' },
  { key: 'progress', label: 'المستلم / المطلوب', numeric: true },
  { key: 'date', label: 'التاريخ' },
  { key: 'status', label: 'الحالة' },
];

const STATUS_FILTER: readonly FieldOption[] = [
  { value: '', label: 'كل الحالات' },
  { value: 'Draft', label: 'مسودة' },
  { value: 'InProgress', label: 'قيد التنفيذ' },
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
 * PO-6S (2026-12-11, owner): the Kitchen side manages the orders of «مخازن المطبخ» like Inventory - create, edit, start,
 * cancel and close short with `Kitchen.Purchases.Manage` (API `kitchen=true` lists them).
 * KW5 (KV2, SU-4, history): the Kitchen side was read-only. The PO list is `Inventory.PurchaseOrders.View`
 * only (no `Kitchen.*` alternative on the API) - a kitchen caller without it sees a pointer to «طلبات المواد», which carry
 * each request's PO number and status, and calls nothing (zero 403).
 */
@Component({
  selector: 'app-purchase-orders-page',
  imports: [
    AmsButton,
    AmsCard,
    AmsEmpty,
    AmsField,
    AmsPill,
    AmsPagedTable,
    AmsCellTemplateDirective,
    PurchaseOrderDrawer,
    RouterLink,
    AmsDate,
  ],
  templateUrl: './purchase-orders-page.html',
  styleUrl: './kitchen-store-page.scss',
})
export class PurchaseOrdersPage {
  private readonly route = inject(ActivatedRoute);
  private readonly scopeStore = inject(ScopeStore);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly columns = COLUMNS;
  protected readonly statusOptions = STATUS_FILTER;
  protected readonly docStatusPill = docStatusPill;
  protected readonly drawer = drawerParam();

  protected readonly side = toSignal(
    this.route.data.pipe(map((d) => (d['context'] as StoreSide) ?? 'kitchen')),
    {
      initialValue: 'kitchen' as StoreSide,
    },
  );
  /** NOAPP: no finance approval - the list opens on every status. */
  protected readonly status = signal('');

  protected readonly version = signal(0);
  /** KW5: the PO list needs `Inventory.PurchaseOrders.View`; a kitchen caller without it reads no route here. */
  protected readonly noAccess = computed(
    () =>
      !this.permissions.hasAny([
        InventoryPermissions.PurchaseOrders.View,
        KitchenPermissions.Purchases.Receive,
        KitchenPermissions.Purchases.Manage,
      ]),
  );
  protected readonly orders = safeHttpResource<readonly PurchaseOrderSummary[]>(() => {
    this.version();
    if (this.noAccess()) return undefined;
    const params = new URLSearchParams({ kind: 'All' });
    if (this.status()) params.set('status', this.status());
    // PO-6S: the Kitchen side lists the orders of the kitchen's warehouses (API `kitchen=true`).
    if (this.side() === 'kitchen') params.set('kitchen', 'true');
    return `/api/inventory/purchase-orders?${params.toString()}`;
  });
  /** KW (gap from KW5): a kitchen caller without `Inventory.PurchaseOrders.View` sees its kitchen's POs through its material
   * requests, which carry the PO number and status (`GET /api/kitchen/material-requests`, `Kitchen.MaterialRequests.View`). */
  /** The line card needs `Kitchen.Production.View`; without it the line number is plain text. */
  protected readonly canOpenLine = computed(() => this.permissions.has(KitchenPermissions.Production.View));
  protected readonly viaRequests = computed(
    () =>
      this.noAccess() &&
      this.side() === 'kitchen' &&
      this.permissions.has(KitchenPermissions.MaterialRequests.View),
  );
  protected readonly requestPos = safeHttpResource<readonly MaterialRequestSummary[]>(() => {
    this.version();
    if (!this.viaRequests()) return undefined;
    return '/api/kitchen/material-requests';
  });
  protected readonly requestPoRows = computed(() =>
    (this.requestPos.value() ?? [])
      .filter((r) => r.purchaseOrderId !== null)
      .sort((a, b) => (b.purchaseOrderNumber ?? '').localeCompare(a.purchaseOrderNumber ?? '')),
  );
  protected readonly rows = computed(() =>
    [...(this.orders.value() ?? [])].sort((a, b) => b.number.localeCompare(a.number)),
  );

  /** UIA-P: the API answers the whole list, so it pages here (search and filters first) — server paging later. */
  protected readonly paging = new PagingQuery(
    () => [this.side(), this.status()],
    {
      total: (): number => this.rows().length,
    },
  );
  protected readonly pageRows = computed(() =>
    clientPage(this.rows(), this.paging.page(), this.paging.pageSize()),
  );
  /** PO-6S: a kitchen-side PO is created for one of «مخازن المطبخ» (`Kitchen.Purchases.Manage`). */
  protected readonly canManageKitchen = computed(() => this.permissions.has(KitchenPermissions.Purchases.Manage));
  protected readonly kitchenWarehouses = safeHttpResource<readonly KitchenWarehouseItem[]>(() =>
    this.side() === 'kitchen' && this.canManageKitchen() ? '/api/kitchen/warehouses' : undefined,
  );
  /** Where a manual PO may go: Inventory side = the operable active main warehouses (`PurchaseOrders.Manage`);
   * Kitchen side = the active kitchen warehouses (`Kitchen.Purchases.Manage`, PO-6S). */
  protected readonly storeOptions = computed<readonly PoStoreOption[]>(() => {
    if (this.side() === 'kitchen') {
      if (!this.canManageKitchen()) return [];
      return (this.kitchenWarehouses.value() ?? [])
        .filter((w) => w.warehouseIsActive)
        .map((w) => ({ id: w.warehouseId, nameAr: w.warehouseNameAr ?? '—' }));
    }
    if (!this.permissions.has(InventoryPermissions.PurchaseOrders.Manage)) return [];
    return this.scopeStore
      .warehouseScope()
      .warehouses.filter(
        (w) => w.isActive && !w.isKitchenStore && this.scopeStore.canOperateWarehouse(w.id),
      )
      .map((w) => ({ id: w.id, nameAr: w.nameAr }));
  });

  protected readonly creating = signal(false);

  constructor() {
    // `?new=1` opens «أمر شراء جديد» with the button's own gate, once the warehouses the caller may write to are in. The
    // load starts here, so a failure left from an earlier page is not taken for this one's.
    if (this.side() !== 'kitchen') this.scopeStore.ensureWarehouseScopeLoaded();
    openOnNewParam(
      () => this.storeOptions().length > 0,
      () => (this.side() === 'kitchen' ? !this.kitchenWarehouses.isLoading() : this.scopeStore.warehouseScopeSettled()),
      () => this.openNew(),
      [],
      () => this.sayWhyNot(),
    );
  }

  /** Asked for by its address, the window may not simply stay away: it needs a warehouse, and there is none. */
  private sayWhyNot(): void {
    if (this.side() === 'kitchen' || !this.permissions.has(InventoryPermissions.PurchaseOrders.Manage)) return;
    this.toast.show(
      this.scopeStore.warehouseScopeError() ? 'تعذّر تحميل المخازن، فلم يُفتح أمر الشراء.' : 'لا يوجد مخزن مسند إليك — اطلب من مدير المخزون إسنادك إلى مخزن.',
      'danger',
    );
  }

  protected readonly rowId = (row: PurchaseOrderSummary) => row.id;
  protected readonly cellText = (row: PurchaseOrderSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'store':
        return row.warehouseNameAr ?? '—';
      case 'kitchen':
        return row.toKitchen ? 'نعم' : 'لا';
      case 'supplier':
        return row.supplierNameAr ?? 'لم يُحدد';
      case 'source':
        return purchaseOrderSourceLabel(row.source);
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
