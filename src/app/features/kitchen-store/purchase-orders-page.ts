import { type HttpResponse, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, effect, inject, linkedSignal, signal, type Signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, firstValueFrom, forkJoin, from, map, of } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { PAGE_PARAM, PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import { injectDocumentsExport } from '@data/inventory/documents-export';
import type { PurchaseOrderFilters, PurchaseOrderSummary } from '@data/inventory/models/purchase-order.model';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import { injectMayStartOrder } from '@data/kitchen/purchase-order-start';
import { inventoryOrderStores, type PurchaseOrderStore } from '@data/kitchen/purchase-order-stores';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsFacetChips } from '@ui/facet-panel/facet-chips';
import type { FacetGroup, FacetSelection } from '@ui/facet-panel/facet.model';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsListFrame, type ReadyList } from '@ui/list-frame/list-frame';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill } from '@ui/pill/pill';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { cairoDateOf, countAr, formatDateOnly, formatDateRange, isolate, todayCairo } from '@util/date';
import { pageThrough } from '@util/page-through';
import { safeRxResource } from '@util/safe-resource';
import { totalCount } from '@util/server-paging';
import { ToastBus } from '@util/toast-bus';
import { NewKitchenOrder, type NewOrderResult } from './drawers/new-kitchen-order';
import { PurchaseOrderDrawer } from './drawers/purchase-order-drawer';
import { addressOf, NO_FILTERS, ORDER_STATUSES, type OrderFilters, type OrderList, readFilters, wireOf } from './order-filters';
import { lateDraftsFirst, orderIsLate, orderStep, type OrderStep } from '@data/inventory/order-step';
import { purchaseOrderSourceLabel } from './store-side';

const LISTS: readonly { readonly key: OrderList; readonly label: string; readonly none: string }[] = [
  { key: 'waiting', label: 'تنتظر الاستلام', none: 'لا يوجد أمر ينتظر الاستلام.' },
  { key: 'drafts', label: 'مسودات', none: 'لا توجد مسودات.' },
  { key: 'all', label: 'الكل', none: 'لا توجد أوامر شراء بعد.' },
];
const STATUSES: readonly FieldOption[] = ORDER_STATUSES.map((value) => ({ value, label: docStatusPill(value).label }));

/** One chosen filter, as its chip says it, and what takes it away. */
interface Chosen {
  readonly key: string;
  readonly label: string;
  readonly text: string;
  readonly without: Partial<OrderFilters>;
}

/** What a read of the list gave; `whole` = every row, not one page. */
interface OrdersRead {
  readonly rows: readonly PurchaseOrderSummary[];
  readonly total: number;
  readonly whole?: boolean;
}
const counted = (res: HttpResponse<readonly PurchaseOrderSummary[]>): OrdersRead => ({ rows: res.body ?? [], total: totalCount(res.headers, res.body?.length ?? 0) });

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
 * for receipt. «مسودات» has the drafts whose day has passed first. The ready lists, the search, the filters and the pages are the server's, and all of it is in the address. A row opens the order's window (`?open=`).
 * The kitchen has its own list (`kitchen-orders-page.ts`), on the same window.
 */
@Component({
  selector: 'app-purchase-orders-page',
  imports: [AmsButton, AmsCellTemplateDirective, AmsDateRange, AmsDialog, AmsFacetChips, AmsField, AmsListFrame, AmsMenuButton, AmsPageFrame, AmsPager, AmsPill, AmsSupplierLookupPicker, AmsTable, NewKitchenOrder, PurchaseOrderDrawer],
  templateUrl: './purchase-orders-page.html',
  styleUrl: './purchase-orders-page.scss',
})
export class PurchaseOrdersPage {
  private readonly api = inject(PurchaseOrdersApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);
  private readonly scopeStore = inject(ScopeStore);
  private readonly toast = inject(ToastBus);
  protected readonly columns = COLUMNS;
  protected readonly docStatusPill = docStatusPill;
  protected readonly drawer = drawerParam();

  // ─── the list and what narrows it, from the address ───
  private readonly query = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  protected readonly filters = computed(() => readFilters(this.query()), { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) });
  protected readonly picked = computed(() => LISTS.find((l) => l.key === this.filters().list) ?? LISTS[0]);

  /** What was asked for last: two changes in one press (the days of a shortcut) are one, for the address follows only later. */
  private readonly wanted = linkedSignal(() => this.filters());
  protected change(changes: Partial<OrderFilters>): void {
    this.wanted.update((f) => ({ ...f, ...changes }));
    // Everything is written at once, back on page 1: a second navigation would cancel the one before it.
    void this.router.navigate([], { relativeTo: this.route, queryParams: { ...addressOf(this.wanted()), [PAGE_PARAM]: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }
  /** One status is looked for among all the orders; a ready list is itself a choice of statuses. */
  protected pickStatus(status: OrderFilters['status']): void {
    this.change(status ? { status, list: 'all' } : { status });
  }
  protected pickList(list: OrderList): void {
    this.change(list === 'all' ? { list } : { list, status: '' });
  }
  protected showAll(): void {
    clearTimeout(this.searchTimer);
    this.change({ ...NO_FILTERS, list: this.filters().list });
  }

  /** What is in the search box; the address has what is searched for once the typing stops. */
  protected readonly typed = linkedSignal(() => this.filters().q);
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  protected onSearch(value: string): void {
    this.typed.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.change({ q: value.trim() }), 300);
  }

  // «تصفية»
  protected readonly filtersOpen = signal(false);
  protected readonly statusOptions = STATUSES;
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() => this.scopeStore.warehouseScope().warehouses.map((w) => ({ value: w.id, label: w.nameAr })));
  protected readonly searchSuppliers = this.reference.searchSuppliers;
  protected readonly supplierLabel = computed(() => this.reference.suppliers().get(this.filters().supplierId)?.nameAr ?? null);
  /** Each chosen filter as a chip, which one press takes away. The days count as one. */
  protected readonly chosen = computed<readonly Chosen[]>(() => {
    const f = this.filters();
    const all: readonly (Chosen & { readonly on: unknown })[] = [
      { key: 'status', label: 'الحالة', on: f.status, text: docStatusPill(f.status).label, without: { status: '' } },
      { key: 'warehouse', label: 'يُستلم في', on: f.warehouseId, text: this.warehouseOptions().find((w) => w.value === f.warehouseId)?.label ?? '—', without: { warehouseId: '' } },
      { key: 'supplier', label: 'المورد', on: f.supplierId, text: this.supplierLabel() ?? '—', without: { supplierId: '' } },
      { key: 'days', label: 'كُتب في', on: f.from || f.to, text: formatDateRange(f.from, f.to), without: { from: '', to: '' } },
      { key: 'item', label: 'الصنف', on: f.itemId, text: this.reference.items().get(f.itemId)?.nameAr ?? '—', without: { itemId: '' } },
    ];
    return all.filter((c) => !!c.on);
  });
  protected readonly chosenGroups = computed<readonly FacetGroup[]>(() => this.chosen().map((c) => ({ key: c.key, label: c.label, options: [{ value: c.key, label: c.text }] })));
  protected readonly chosenSelection = computed<FacetSelection>(() => Object.fromEntries(this.chosen().map((c) => [c.key, [c.key]])));
  /** Only the filters `kept` names stay; the list on screen stays too. */
  protected keepChosen(kept: FacetSelection): void {
    this.change(Object.assign({}, ...this.chosen().filter((c) => !kept[c.key]?.length).map((c) => c.without)));
  }

  protected readonly narrowed = computed(() => !!this.filters().q || this.chosen().length > 0);
  protected readonly emptyTitle = computed(() => (this.narrowed() ? 'لا توجد أوامر بهذا البحث.' : this.picked().none));

  protected readonly paging = new PagingQuery(() => this.filters(), { total: () => this.total(), fit: true });
  protected readonly orders = safeRxResource({
    params: () => {
      // Read once, with as many rows as the window holds.
      if (!this.paging.sizeReady()) return undefined;
      const filters = wireOf(this.filters());
      return this.filters().list === 'drafts' ? { filters, page: null } : { filters, page: { page: this.paging.page() - 1, pageSize: this.paging.pageSize() } };
    },
    stream: ({ params: { filters, page } }) => (page ? this.api.listPage({ ...filters, ...page }).pipe(map(counted)) : from(this.everyDraft(filters))),
  });
  /** «مسودات» is read whole and cut into pages here: the API cannot put the drafts whose day has passed first. */
  private async everyDraft(filters: PurchaseOrderFilters): Promise<OrdersRead> {
    const { items, totalCount: total } = await pageThrough(
      async (page, pageSize) => {
        const { rows, total: all } = counted(await firstValueFrom(this.api.listPage({ ...filters, page, pageSize })));
        return { items: rows, totalCount: all };
      },
      { firstPage: 0 },
    );
    return { rows: lateDraftsFirst(items, todayCairo()), total, whole: true };
  }
  protected readonly rows = computed<readonly PurchaseOrderSummary[]>(() => {
    const read = this.orders.value();
    if (!read?.whole) return read?.rows ?? [];
    const from = (this.paging.page() - 1) * this.paging.pageSize();
    return read.rows.slice(from, from + this.paging.pageSize());
  });
  protected readonly total: Signal<number> = computed((): number => this.orders.value()?.total ?? 0);

  /** Each count is what its list would show; one that did not come is «—». */
  private readonly counts = safeRxResource({
    params: () => LISTS.map((l) => wireOf({ ...this.filters(), list: l.key })),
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
    LISTS.map(({ key, label }, i) => ({ key, label, on: key === this.filters().list, count: this.counts.value()?.[i] ?? null })),
  );

  /** The orders chosen for one file: of the rows on screen only. */
  protected readonly exporting = injectDocumentsExport('purchase-orders');
  protected readonly selected = linkedSignal<unknown, ReadonlySet<string>>({ source: () => [this.filters(), this.paging.page(), this.paging.pageSize()], computation: () => new Set() });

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
    }, todayCairo());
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
    effect(() => {
      const { supplierId, itemId } = this.filters();
      untracked(() => {
        if (supplierId) this.reference.resolveSuppliers([supplierId]);
        if (itemId) this.reference.resolveItems([itemId]);
      });
    });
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
