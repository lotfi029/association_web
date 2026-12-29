import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { Component, computed, inject, signal } from '@angular/core';
import { formatInstantCairo } from '@core/date/date';
import { number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import type { PurchaseOrderSummary } from '@data/inventory/models/purchase-order.model';
import { inventoryOrderStores } from '@data/kitchen/purchase-order-stores';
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
 * W5 (KS-W2 W8, prototype v3.5 `vKPosCtx`) — «أوامر الشراء» of the inventory: every PO in scope (`kind=All` — a PO list is
 * not a stock list). Columns number, store, kitchen, supplier, source (يدوي / فحص وجبة / خطة إنتاج), received / ordered,
 * date, status; a status filter; «أمر شراء جديد» for a caller who may write to one of the stores. The drawer (`?open=`)
 * holds every action. The kitchen has its own list since association_docs#97 (`kitchen-orders-page.ts`), on the same drawer.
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
  ],
  templateUrl: './purchase-orders-page.html',
  styleUrl: './kitchen-store-page.scss',
})
export class PurchaseOrdersPage {
  private readonly scopeStore = inject(ScopeStore);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly columns = COLUMNS;
  protected readonly statusOptions = STATUS_FILTER;
  protected readonly docStatusPill = docStatusPill;
  protected readonly drawer = drawerParam();

  /** NOAPP: no finance approval - the list opens on every status. */
  protected readonly status = signal('');
  /** `?itemId=`: the orders of one item, opened from the item (association_docs#235). */
  private readonly itemParam = drawerParam('itemId');
  protected readonly itemId = this.itemParam.id;
  protected readonly itemName = computed(() => this.referenceStore.items().get(this.itemId() ?? '')?.nameAr ?? '—');
  protected allItems(): void {
    this.itemParam.close();
  }

  protected readonly version = signal(0);
  protected readonly noAccess = computed(() => !this.permissions.has(InventoryPermissions.PurchaseOrders.View));
  protected readonly orders = safeHttpResource<readonly PurchaseOrderSummary[]>(() => {
    this.version();
    if (this.noAccess()) return undefined;
    const params = new URLSearchParams({ kind: 'All' });
    if (this.status()) params.set('status', this.status());
    const item = this.itemId();
    if (item) params.set('itemId', item);
    return `/api/inventory/purchase-orders?${params.toString()}`;
  });
  protected readonly rows = computed(() =>
    [...(this.orders.value() ?? [])].sort((a, b) => b.number.localeCompare(a.number)),
  );

  /** UIA-P: the API answers the whole list, so it pages here (search and filters first) — server paging later. */
  protected readonly paging = new PagingQuery(
    () => [this.status(), this.itemId()],
    {
      total: (): number => this.rows().length,
    },
  );
  protected readonly pageRows = computed(() =>
    clientPage(this.rows(), this.paging.page(), this.paging.pageSize()),
  );
  /** Where a manual PO may go: the operable active main warehouses (`PurchaseOrders.Manage`). */
  protected readonly storeOptions = computed<readonly PoStoreOption[]>(() => inventoryOrderStores(this.permissions, this.scopeStore));

  protected readonly creating = signal(false);

  constructor() {
    // `?new=1` opens «أمر شراء جديد» with the button's own gate, once the warehouses the caller may write to are in. The
    // load starts here, so a failure left from an earlier page is not taken for this one's.
    this.scopeStore.ensureWarehouseScopeLoaded();
    openOnNewParam(
      () => this.storeOptions().length > 0,
      () => this.scopeStore.warehouseScopeSettled(),
      () => this.openNew(),
      [],
      () => this.sayWhyNot(),
    );
  }

  /** Asked for by its address, the window may not simply stay away: it needs a warehouse, and there is none. */
  private sayWhyNot(): void {
    if (!this.permissions.has(InventoryPermissions.PurchaseOrders.Manage)) return;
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
