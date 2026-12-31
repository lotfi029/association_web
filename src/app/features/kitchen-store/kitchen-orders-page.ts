import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { PURCHASE_ORDER_READ } from '@core/nav/record-pages';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { OPEN_PURCHASE_ORDER_STATUSES, type PurchaseOrderSummary } from '@data/inventory/models/purchase-order.model';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import type { MaterialRequestSummary } from '@data/kitchen/models/kv2.model';
import { injectMayStartOrder } from '@data/kitchen/purchase-order-start';
import { kitchenOrderStores } from '@data/kitchen/purchase-order-stores';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsListFrame, type ReadyList } from '@ui/list-frame/list-frame';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill } from '@ui/pill/pill';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { arabicIncludes } from '@util/arabic-normalize';
import { countAr, formatDateOnly } from '@util/date';
import { safeHttpResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { NewKitchenOrder, type NewOrderResult } from './drawers/new-kitchen-order';
import { PurchaseOrderDrawer } from './drawers/purchase-order-drawer';
import { purchaseOrderSourceLabel } from './store-side';

type OrderList = 'open' | 'received' | 'all';

const LISTS: Readonly<Record<OrderList, { readonly label: string; readonly none: string; readonly has: (o: PurchaseOrderSummary) => boolean }>> = {
  open: { label: 'مفتوحة', none: 'لا توجد أوامر مفتوحة.', has: (o) => OPEN_PURCHASE_ORDER_STATUSES.includes(o.status) },
  received: { label: 'مستلمة', none: 'لا توجد أوامر مستلمة.', has: (o) => o.status === 'Received' || o.status === 'ClosedShort' },
  all: { label: 'الكل', none: 'لا توجد أوامر شراء.', has: () => true },
};

const COLUMNS: readonly TableColumn[] = [
  { key: 'supplier', label: 'المورد', stackRole: 'main' },
  { key: 'items', label: 'الأصناف' },
  { key: 'store', label: 'يُستلم في', hideAt: 'drawer' },
  { key: 'date', label: 'التاريخ' },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
  { key: 'action', label: 'الخطوة التالية', stackRole: 'action' },
];

/** The orders of who may read none, by the material requests that carry them. */
const REQUEST_COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'أمر الشراء', stackRole: 'main' },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
  { key: 'request', label: 'طلب المواد' },
  { key: 'line', label: 'بند الإنتاج' },
  { key: 'date', label: 'التسليم المطلوب' },
];

/**
 * association_docs#97 «أوامر الشراء» in the kitchen: the orders of «مخازن المطبخ» in three ready lists, each row with its
 * next button - «تأكيد الأمر» works from the row, «استلام» opens the order's window on the rows to receive. The inventory
 * keeps its own page (`purchase-orders-page.ts`); both open the same window. A caller who may read no order sees the ones
 * its material requests carry, and nothing is ever refused.
 */
@Component({
  selector: 'app-kitchen-orders-page',
  imports: [
    AmsButton,
    AmsCard,
    AmsCellTemplateDirective,
    AmsEmpty,
    AmsListFrame,
    AmsMenuButton,
    AmsPageFrame,
    AmsPager,
    AmsPill,
    AmsTable,
    NewKitchenOrder,
    PurchaseOrderDrawer,
    RouterLink,
  ],
  templateUrl: './kitchen-orders-page.html',
  styleUrl: './kitchen-orders-page.scss',
})
export class KitchenOrdersPage {
  private readonly api = inject(PurchaseOrdersApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);
  private readonly toast = inject(ToastBus);
  protected readonly columns = COLUMNS;
  protected readonly docStatusPill = docStatusPill;
  protected readonly drawer = drawerParam();

  protected readonly canRead = computed(() => this.permissions.hasAny(PURCHASE_ORDER_READ));
  /** The API answers the whole list: the ready lists, the search and the pages are made here. */
  protected readonly orders = safeHttpResource<readonly PurchaseOrderSummary[]>(() =>
    this.canRead() ? '/api/inventory/purchase-orders?kind=All&kitchen=true' : undefined,
  );

  // ─── the list ───
  private readonly listParam = drawerParam('list');
  protected readonly list = computed<OrderList>(() => {
    const asked = this.listParam.id();
    return asked === 'received' || asked === 'all' ? asked : 'open';
  });
  protected readonly search = signal('');
  protected readonly lists = computed<readonly ReadyList<OrderList>[]>(() => {
    const all = this.orders.value();
    return (Object.keys(LISTS) as OrderList[]).map((key) => ({ key, label: LISTS[key].label, count: all ? all.filter(LISTS[key].has).length : null, on: this.list() === key }));
  });
  private readonly found = computed(() =>
    (this.orders.value() ?? [])
      .filter((o) => LISTS[this.list()].has(o) && arabicIncludes(`${this.supplier(o)} ${o.number}`, this.search()))
      .sort((a, b) => b.number.localeCompare(a.number)),
  );
  protected readonly paging = new PagingQuery(() => [this.list(), this.search()], { total: () => this.found().length, fit: true });
  /** What is ticked: it goes with the rows, so another page, search or filter drops it. */
  protected readonly chosen = linkedSignal<unknown, ReadonlySet<string>>({ source: () => [this.list(), this.search(), this.paging.page(), this.paging.pageSize()], computation: () => new Set() });
  protected readonly exporting = injectDocumentsExport('purchase-orders');
  protected readonly page = computed(() => clientPage(this.found(), this.paging.page(), this.paging.pageSize()));
  protected readonly emptyTitle = computed(() => (this.search().trim() ? 'لا نتائج لهذا البحث.' : LISTS[this.list()].none));

  protected pick(list: OrderList): void {
    if (list === 'open') this.listParam.close();
    else this.listParam.open(list);
  }

  protected readonly rowId = (o: PurchaseOrderSummary) => o.id;
  protected supplier(o: PurchaseOrderSummary): string {
    return o.supplierNameAr ?? 'الجمعية';
  }
  protected readonly cellText = (o: PurchaseOrderSummary, key: string): string => {
    switch (key) {
      case 'supplier':
        return this.supplier(o);
      case 'items':
        return o.lineCount ? countAr(o.lineCount, 'صنف واحد', 'صنفان', 'أصناف', 'صنفًا') : 'لا أصناف بعد';
      case 'store':
        return o.warehouseNameAr ?? '—';
      case 'date':
        return formatInstantCairo(o.createdAtUtc);
      case 'status':
        return docStatusPill(o.status).label;
      default:
        return '';
    }
  };
  protected received(o: PurchaseOrderSummary): string {
    return `استُلم ${number(o.receivedQuantity)} من ${number(o.orderedQuantity)}`;
  }
  protected source(o: PurchaseOrderSummary): string {
    return purchaseOrderSourceLabel(o.source);
  }

  // ─── the next button ───
  protected readonly canStart = injectMayStartOrder();
  protected canReceive(o: PurchaseOrderSummary): boolean {
    return (o.status === 'InProgress' || o.status === 'PartiallyReceived') && o.toKitchen && this.permissions.has(KitchenPermissions.Purchases.Receive);
  }
  protected readonly starting = signal(false);

  protected async start(o: PurchaseOrderSummary): Promise<void> {
    this.starting.set(true);
    try {
      await firstValueFrom(this.api.send(o.id));
      this.toast.show(`تأكَّد أمر الشراء ${o.number}.`, 'success');
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errors.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.starting.set(false);
      this.orders.reload();
    }
  }

  // ─── a new order ───
  private readonly kitchenStores = kitchenOrderStores(() => true);
  /** Empty without `Kitchen.Purchases.Manage`: an order by hand is not the cook's to write. */
  protected readonly stores = this.kitchenStores.stores;
  protected readonly creating = signal(false);
  /** What a new order made only in part has to say, in its own window. */
  private readonly notice = signal<NewOrderResult | null>(null);
  protected readonly noticeShown = computed(() => {
    const notice = this.notice();
    return notice && notice.id === this.drawer.id() ? notice.notice : null;
  });

  constructor() {
    openOnNewParam(
      () => this.stores().length > 0,
      () => !this.kitchenStores.isLoading(),
      () => this.creating.set(true),
    );
  }

  protected onCreated(result: NewOrderResult): void {
    this.creating.set(false);
    this.notice.set(result);
    this.drawer.open(result.id);
    this.orders.reload();
  }
  protected onChanged(): void {
    this.notice.set(null);
    this.orders.reload();
  }

  // ─── the orders of who may read none: through its material requests ───
  protected readonly viaRequests = computed(() => !this.canRead() && this.permissions.has(KitchenPermissions.MaterialRequests.View));
  /** The line card needs `Kitchen.Production.View`; without it the line number is plain text. */
  protected readonly canOpenLine = computed(() => this.permissions.has(KitchenPermissions.Production.View));
  protected readonly requests = safeHttpResource<readonly MaterialRequestSummary[]>(() => (this.viaRequests() ? '/api/kitchen/material-requests' : undefined));
  protected readonly requestColumns = REQUEST_COLUMNS;
  protected readonly requestId = (r: MaterialRequestSummary) => r.id;
  protected readonly requestText = (r: MaterialRequestSummary, key: string): string => (key === 'date' ? formatDateOnly(r.requestedDeliveryDate) : '');
  protected readonly requestRows = computed(() =>
    (this.requests.value() ?? [])
      .filter((r) => r.purchaseOrderId !== null)
      .sort((a, b) => (b.purchaseOrderNumber ?? '').localeCompare(a.purchaseOrderNumber ?? '')),
  );
}
