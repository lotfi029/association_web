import { Component, computed, DestroyRef, inject, linkedSignal, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { number } from '@core/format/format';
import { PAGE_PARAM, PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, SuppliersPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import type { SupplierSummary } from '@data/suppliers/models/supplier.model';
import { AmsButton } from '@ui/button/button';
import { AmsListFrame, type ReadyList } from '@ui/list-frame/list-frame';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { countAr } from '@util/date';
import { telHref } from '@util/phone';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';
import { totalCount } from '@util/server-paging';
import { SupplierForm } from '../drawer/supplier-form';
import { SupplierWindow } from '../drawer/supplier-window';

type SupplierList = 'all' | 'off';
interface Filters {
  readonly list: SupplierList;
  readonly q: string;
}
const LISTS: readonly { readonly key: SupplierList; readonly label: string; readonly none: string }[] = [
  { key: 'all', label: 'الكل', none: 'لا يوجد موردون بعد.' },
  { key: 'off', label: 'موقوفون', none: 'لا يوجد مورد موقوف.' },
];

/** What a list asks for. «Vendor» is every type the purchase orders take, so a donor is never here; a stopped vendor is in «الكل» too. */
const wireOf = ({ list, q }: Filters): Record<string, string | boolean> => ({
  supplierType: 'Vendor', ...(list === 'off' ? { active: false } : { includeInactive: true }), ...(q ? { search: q } : {}),
});

/** «الموردون» (association_docs#246): the vendors only. The ready list, the search and the page are the server's, and in the address. */
@Component({
  selector: 'app-suppliers-list-page',
  imports: [AmsButton, AmsCellTemplateDirective, AmsListFrame, AmsOpener, AmsPageFrame, AmsPager, AmsPill, AmsTable, SupplierForm, SupplierWindow],
  templateUrl: './suppliers-list.html',
  styleUrl: './suppliers-list.scss',
})
export class SuppliersListPage {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly permissions = inject(PermissionService);
  private readonly orders = inject(PurchaseOrdersApiService);
  protected readonly telHref = telHref;

  // ─── the list and what narrows it, from the address ───
  private readonly query = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  protected readonly filters = computed<Filters>(() => ({ list: this.query().get('list') === 'off' ? 'off' : 'all', q: (this.query().get('q') ?? '').trim() }), {
    equal: (a, b) => a.list === b.list && a.q === b.q,
  });
  protected readonly picked = computed(() => LISTS.find((l) => l.key === this.filters().list) ?? LISTS[0]);
  /** What was asked for last: the address follows only later. */
  private readonly wanted = linkedSignal(() => this.filters());
  protected change(changes: Partial<Filters>): void {
    this.wanted.update((f) => ({ ...f, ...changes }));
    const { list, q } = this.wanted();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { list: list === 'all' ? null : list, q: q || null, [PAGE_PARAM]: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
  /** What is in the search box; the address has what is searched for once the typing stops. */
  protected readonly typed = linkedSignal(() => this.filters().q);
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  protected onSearch(value: string): void {
    this.typed.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.change({ q: value.trim() }), 300);
  }
  protected showAll(): void {
    clearTimeout(this.searchTimer);
    this.change({ q: '' });
  }
  protected readonly emptyTitle = computed(() => (this.filters().q ? 'لا يوجد مورد بهذا البحث.' : this.picked().none));

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.searchTimer));
  }

  protected readonly paging = new PagingQuery(() => this.filters(), { total: (): number => this.total(), fit: true });
  protected readonly suppliers = safeHttpResource<readonly SupplierSummary[]>(() =>
    this.paging.sizeReady() ? { url: '/api/suppliers', params: { ...wireOf(this.filters()), ...this.paging.params() } } : undefined,
  );
  protected readonly rows = computed(() => this.suppliers.value() ?? []);
  protected readonly total = computed(() => totalCount(this.suppliers.headers(), this.rows().length));

  /** Each count is what its list would show; one that did not come is «—». */
  private readonly counts = LISTS.map(({ key }) =>
    safeHttpResource<readonly SupplierSummary[]>(() => ({ url: '/api/suppliers', params: { ...wireOf({ ...this.filters(), list: key }), page: 0, pageSize: 1 } })),
  );
  protected readonly lists = computed<readonly ReadyList<SupplierList>[]>(() =>
    LISTS.map(({ key, label }, i) => ({ key, label, on: key === this.filters().list, count: this.counts[i].hasValue() ? totalCount(this.counts[i].headers(), 0) : null })),
  );

  protected readonly columns = computed<readonly TableColumn[]>(() => [
    { key: 'supplier', label: 'المورد', stackRole: 'main', rowHeader: true },
    { key: 'phone', label: 'الهاتف' },
    ...(this.permissions.has(SuppliersPermissions.SupplierProducts.View) ? [{ key: 'items', label: 'أصنافه', drops: 1 }] : []),
    { key: 'status', label: 'الحالة', stackRole: 'end' },
    ...(this.canSeeOrders() ? [{ key: 'orders', label: 'يحتاج إلى' }] : []),
  ]);
  protected readonly rowId = (s: SupplierSummary): string => s.id;
  protected readonly cellText = (s: SupplierSummary, key: string): string => (key === 'items' && s.catalogueCount != null ? number(s.catalogueCount) : '—');

  // ─── the orders that wait for receipt: one read for the rows on screen ───
  private readonly canSeeOrders = computed(() => this.permissions.has(InventoryPermissions.PurchaseOrders.View));
  private readonly shownIds = computed(() => (this.canSeeOrders() ? this.rows().map((s) => s.id) : []));
  private readonly waitingRes = safeRxResource({
    params: () => (this.shownIds().length ? this.shownIds() : undefined),
    stream: ({ params }) => this.orders.awaitingBySupplier(params),
  });
  /** By supplier; one with none is not in it. Null while it is not here. */
  protected readonly waiting = computed(() => {
    const rows = this.waitingRes.value();
    return rows ? new Map(rows.map((r) => [r.supplierId, r.count])) : null;
  });
  protected ordersText(n: number): string {
    return countAr(n, 'أمر ينتظر الاستلام', 'أمران ينتظران الاستلام', 'أوامر تنتظر الاستلام', 'أمرًا ينتظر الاستلام');
  }
  protected openOrders(supplierId: string): void {
    void this.router.navigate(['/inventory/purchase-orders'], { queryParams: { supplierId, list: 'waiting' } });
  }

  protected readonly canCreate = computed(() => this.permissions.has(SuppliersPermissions.Suppliers.Create));
  protected readonly creating = signal(false);
  protected onCreated(id: string): void {
    this.reread();
    this.show(id);
  }
  /** An old link or a search hit may name a donor: the donors are not here. */
  protected openSponsor(id: string): void {
    void this.router.navigate(['/sponsors', id], { replaceUrl: true });
  }
  /** Something was done to a supplier: the rows, their orders and the counts may have changed. */
  protected reread(): void {
    this.suppliers.reload();
    this.waitingRes.reload();
    for (const count of this.counts) count.reload();
  }

  // ─── the supplier's window ───
  protected readonly drawer = drawerParam();
  protected readonly section = drawerParam('section');
  /** Another supplier, or none: the tab leaves the address with the one before. */
  protected show(id: string | null): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { open: id, section: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }
}
