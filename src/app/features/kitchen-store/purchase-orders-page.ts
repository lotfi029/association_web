import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, signal, type Signal } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, firstValueFrom, forkJoin, map, of } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { listParam } from '@core/router/list-param';
import { openOnNewParam } from '@core/router/new-param';
import type { PurchaseOrderFilters, PurchaseOrderSummary } from '@data/inventory/models/purchase-order.model';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import { injectMayStartOrder } from '@data/kitchen/purchase-order-start';
import { inventoryOrderStores, type PurchaseOrderStore } from '@data/kitchen/purchase-order-stores';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsListFrame, type ReadyList } from '@ui/list-frame/list-frame';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill } from '@ui/pill/pill';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { cairoDateOf, countAr, formatDateOnly, isolate, todayCairo } from '@util/date';
import { safeRxResource } from '@util/safe-resource';
import { totalCount } from '@util/server-paging';
import { ToastBus } from '@util/toast-bus';
import { NewKitchenOrder, type NewOrderResult } from './drawers/new-kitchen-order';
import { PurchaseOrderDrawer } from './drawers/purchase-order-drawer';
import { orderIsLate, orderStep, type OrderStep } from './order-step';
import { purchaseOrderSourceLabel } from './store-side';

type OrderList = 'waiting' | 'drafts' | 'all';

/** `holds`: what the list asks the API for. */
const LISTS: readonly { readonly key: OrderList; readonly label: string; readonly none: string; readonly holds: PurchaseOrderFilters }[] = [
  { key: 'waiting', label: 'تنتظر الاستلام', none: 'لا يوجد أمر ينتظر الاستلام.', holds: { awaitingReceipt: true } },
  { key: 'drafts', label: 'مسودات', none: 'لا توجد مسودات.', holds: { status: 'Draft' } },
  { key: 'all', label: 'الكل', none: 'لا توجد أوامر شراء بعد.', holds: {} },
];
const STATUSES: readonly FieldOption[] = (['Draft', 'InProgress', 'PartiallyReceived', 'Received', 'ClosedShort', 'Cancelled'] as const).map((value) => ({
  value,
  label: docStatusPill(value).label,
}));

const COLUMNS: readonly TableColumn[] = [
  { key: 'supplier', label: 'المورد', stackRole: 'main' },
  { key: 'items', label: 'الأصناف' },
  { key: 'store', label: 'يُستلم في', hideAt: 'drawer' },
  { key: 'needed', label: 'مطلوب قبل' },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
  { key: 'action', label: 'الخطوة التالية', stackRole: 'action' },
];

/**
 * «أوامر الشراء» of the inventory (association_docs#241): every order in the person's scope (`kind=All`), opening on what waits
 * for receipt. The ready lists, the search, the filters and the pages are the server's. A row opens the order's window (`?open=`).
 * The kitchen has its own list (`kitchen-orders-page.ts`), on the same window.
 */
@Component({
  selector: 'app-purchase-orders-page',
  imports: [AmsButton, AmsCellTemplateDirective, AmsDateRange, AmsDialog, AmsField, AmsListFrame, AmsPageFrame, AmsPager, AmsPill, AmsSupplierLookupPicker, AmsTable, NewKitchenOrder, PurchaseOrderDrawer],
  templateUrl: './purchase-orders-page.html',
  styleUrl: './purchase-orders-page.scss',
})
export class PurchaseOrdersPage {
  private readonly api = inject(PurchaseOrdersApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);
  private readonly scopeStore = inject(ScopeStore);
  private readonly toast = inject(ToastBus);
  protected readonly columns = COLUMNS;
  protected readonly docStatusPill = docStatusPill;
  protected readonly drawer = drawerParam();

  // ─── the list ───
  protected readonly list = listParam(LISTS.map((l) => l.key), 'waiting');
  protected readonly picked = computed(() => LISTS.find((l) => l.key === this.list()) ?? LISTS[0]);
  /** «الكل» holds every order, or those of the one status chosen in «تصفية». */
  private holds(list: OrderList): PurchaseOrderFilters {
    return list === 'all' ? { status: this.status() } : (LISTS.find((l) => l.key === list) ?? LISTS[0]).holds;
  }
  /** What is in the search box, and what is searched for once the typing stops. */
  protected readonly typed = signal('');
  private readonly search = signal('');
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  protected onSearch(value: string): void {
    this.typed.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.search.set(value.trim()), 300);
  }

  // «تصفية»
  protected readonly filtersOpen = signal(false);
  protected readonly warehouseId = signal('');
  protected readonly supplierId = signal<string | null>(null);
  /** One status is looked for among all the orders; a ready list is itself a choice of statuses. */
  protected readonly status = signal('');
  protected readonly statusOptions = STATUSES;
  protected pickStatus(status: string): void {
    this.status.set(status);
    if (status) this.list.set('all');
  }
  protected pickList(list: OrderList): void {
    if (list !== 'all') this.status.set('');
    this.list.set(list);
  }
  protected readonly from = signal('');
  protected readonly to = signal('');
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() => this.scopeStore.warehouseScope().warehouses.map((w) => ({ value: w.id, label: w.nameAr })));
  protected readonly searchSuppliers = this.reference.searchSuppliers;
  protected readonly supplierLabel = computed(() => this.reference.suppliers().get(this.supplierId() ?? '')?.nameAr ?? null);
  /** The days count as one filter. */
  protected readonly filtersChosen = computed(() => [this.status(), this.warehouseId(), this.supplierId(), this.from() || this.to()].filter((v) => !!v).length);
  protected clearFilters(): void {
    this.status.set('');
    this.warehouseId.set('');
    this.supplierId.set(null);
    this.from.set('');
    this.to.set('');
  }

  /** Everything that narrows the list but the ready list itself. */
  private readonly filters = computed<PurchaseOrderFilters>(() => {
    // The earlier day first: the API refuses an end before its start.
    const [from, to] = this.from() && this.to() && this.from() > this.to() ? [this.to(), this.from()] : [this.from(), this.to()];
    return { kind: 'All', search: this.search(), warehouseId: this.warehouseId(), supplierId: this.supplierId() ?? '', from, to };
  });
  protected readonly narrowed = computed(() => !!this.search() || this.filtersChosen() > 0);
  protected readonly emptyTitle = computed(() => (this.narrowed() ? 'لا توجد أوامر بهذا البحث.' : this.picked().none));
  protected showAll(): void {
    clearTimeout(this.searchTimer);
    this.typed.set('');
    this.search.set('');
    this.clearFilters();
  }

  protected readonly paging = new PagingQuery(() => [this.list(), this.status(), this.filters()], { total: () => this.total(), fit: true });
  protected readonly orders = safeRxResource({
    // Read once, with as many rows as the window holds.
    params: () => (this.paging.sizeReady() ? { ...this.filters(), ...this.holds(this.list()), page: this.paging.page() - 1, pageSize: this.paging.pageSize() } : undefined),
    stream: ({ params }) => this.api.listPage(params),
  });
  protected readonly rows = computed<readonly PurchaseOrderSummary[]>(() => this.orders.value()?.body ?? []);
  protected readonly total: Signal<number> = computed((): number => totalCount(this.orders.value()?.headers, this.rows().length));

  /** Each count is what its list would show; one that did not come is «—». */
  private readonly counts = safeRxResource({
    params: () => LISTS.map((l) => ({ ...this.filters(), ...this.holds(l.key) })),
    stream: ({ params }) =>
      forkJoin(
        params.map((filters) =>
          this.api.listPage({ ...filters, page: 0, pageSize: 1 }).pipe(
            map((res) => totalCount(res.headers, res.body?.length ?? 0)),
            catchError(() => of(null)),
          ),
        ),
      ),
  });
  protected readonly lists = computed<readonly ReadyList<OrderList>[]>(() =>
    LISTS.map(({ key, label }, i) => ({ key, label, on: key === this.list(), count: this.counts.value()?.[i] ?? null })),
  );

  protected readonly rowId = (o: PurchaseOrderSummary) => o.id;
  protected readonly cellText = (o: PurchaseOrderSummary, key: string): string => {
    switch (key) {
      case 'supplier':
        return o.supplierNameAr ?? 'بلا مورد';
      case 'items':
        return o.lineCount ? countAr(o.lineCount, 'صنف واحد', 'صنفان', 'أصناف', 'صنفًا') : 'لا أصناف بعد';
      case 'store':
        return o.warehouseNameAr ?? '—';
      case 'needed':
        return formatDateOnly(o.requestedDeliveryDate);
      default:
        return '';
    }
  };
  protected writtenOn(o: PurchaseOrderSummary): string {
    return formatDateOnly(cairoDateOf(o.createdAtUtc));
  }
  protected isLate(o: PurchaseOrderSummary): boolean {
    return orderIsLate(o, todayCairo());
  }
  protected received(o: PurchaseOrderSummary): string {
    return `استُلم ${number(o.receivedQuantity)} من ${number(o.orderedQuantity)}`;
  }
  protected source(o: PurchaseOrderSummary): string {
    return purchaseOrderSourceLabel(o.source);
  }

  // ─── the next step ───
  /** The page loads the warehouses itself, for everyone. */
  private readonly mayConfirm = injectMayStartOrder(() => false);
  /** Receiving into the stock is a purchase receipt, for who may write one into the order's warehouse. */
  private mayReceiveInStock(o: PurchaseOrderSummary): boolean {
    return this.permissions.has(InventoryPermissions.StockEntries.Create) && this.scopeStore.canOperateWarehouse(o.warehouseId);
  }
  private mayReceiveInKitchen(o: PurchaseOrderSummary): boolean {
    return o.toKitchen && this.permissions.has(KitchenPermissions.Purchases.Receive);
  }
  protected step(o: PurchaseOrderSummary): OrderStep | null {
    return orderStep(o, {
      confirm: this.mayConfirm(o),
      edit: this.permissions.has(InventoryPermissions.PurchaseOrders.Manage) && this.scopeStore.canOperateWarehouse(o.warehouseId),
      receive: this.mayReceiveInStock(o) || this.mayReceiveInKitchen(o),
    });
  }

  protected readonly confirming = signal(false);
  protected act(o: PurchaseOrderSummary, step: OrderStep): void {
    if (step.do === 'confirm') void this.confirm(o);
    // The window of a kitchen's order receives in its rows, and offers the stock's receipt beside it.
    else if (step.do === 'receive' && !this.mayReceiveInKitchen(o)) this.receive(o);
    else this.drawer.open(o.id);
  }
  /** The receipt's own page, filled with what is left of the order. */
  private receive(o: PurchaseOrderSummary): void {
    void this.router.navigate(['/inventory/documents/new'], { queryParams: { type: 'PurchaseReceipt', receiptKind: 'Purchase', purchaseOrderId: o.id } });
  }
  private async confirm(o: PurchaseOrderSummary): Promise<void> {
    this.confirming.set(true);
    try {
      await firstValueFrom(this.api.send(o.id));
      this.toast.show(`تأكَّد أمر الشراء ${isolate(o.number)}، وينتظر الاستلام.`, 'success');
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errors.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.confirming.set(false);
      this.refresh();
    }
  }

  // ─── a new order ───
  /** Where an order by hand may go: the active main warehouses the person operates. */
  protected readonly storeOptions = computed<readonly PurchaseOrderStore[]>(() => inventoryOrderStores(this.permissions, this.scopeStore));
  protected readonly creating = signal(false);
  /** What a new order made only in part has to say, in its own window. */
  private readonly notice = signal<NewOrderResult | null>(null);
  protected readonly noticeShown = computed(() => {
    const notice = this.notice();
    return notice && notice.id === this.drawer.id() ? notice.notice : null;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.searchTimer));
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

  protected openNew(): void {
    this.drawer.close();
    this.creating.set(true);
  }
  protected onCreated(result: NewOrderResult): void {
    this.creating.set(false);
    this.notice.set(result);
    this.drawer.open(result.id);
    this.refresh();
  }
  protected onChanged(): void {
    this.notice.set(null);
    this.refresh();
  }
  protected refresh(): void {
    this.orders.reload();
    this.counts.reload();
  }
}
