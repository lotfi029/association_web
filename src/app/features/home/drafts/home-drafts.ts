import { NgTemplateOutlet } from '@angular/common';
import type { HttpResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom, map, type Observable } from 'rxjs';
import { formatDateOnly, todayCairo } from '@core/date/date';
import { PURCHASE_ORDER_READ } from '@core/nav/record-pages';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions, InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import { EntriesApiService } from '@data/finance/entries-api.service';
import { LoansApiService } from '@data/finance/loans-api.service';
import { ReconciliationsApiService } from '@data/finance/reconciliations-api.service';
import { TransactionsApiService } from '@data/finance/transactions-api.service';
import { DocumentsApiService } from '@data/inventory/documents-api.service';
import { LendingApiService } from '@data/inventory/lending-api.service';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import { KitchenMealsOutApiService } from '@data/kitchen/kitchen-meals-out-api.service';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsIcon } from '@ui/icon/icon';
import { AmsLoadError } from '@ui/load-state/load-state';
import { mediaSignal, PHONE_QUERY } from '@util/media';
import { type PagedRows, pageThrough } from '@util/page-through';
import { safeResource } from '@util/safe-resource';
import { totalCount } from '@util/server-paging';
import {
  distributionDraft,
  type Draft,
  documentDraft,
  type DraftNames,
  entryDraft,
  lendingDraft,
  lineDraft,
  loanDraft,
  newestFirst,
  purchaseOrderDraft,
  reconciliationDraft,
  transactionDraft,
} from './draft';

/** How many show before «عرض الباقي». */
const NEWEST = 3;

/** A name that is not in: «—» for whoever has a way to read it, nothing for the others. */
const nameOr = (readable: boolean, name: string | undefined): string | undefined => name ?? (readable ? '—' : undefined);

/** What every list is asked for (a loan says «draft» in a filter of its own). */
const MINE = { status: 'Draft', createdByMe: true } as const;

const paged = <T>(r: HttpResponse<readonly T[]>): PagedRows<T> => ({ items: r.body ?? [], totalCount: totalCount(r.headers, r.body?.length ?? 0) });

/**
 * «أكمل ما بدأته»: the person's own documents still in draft, the newest three, each a link to where it is finished; the
 * rest open in place, since they are of nine kinds, each with a list of its own. Nothing at all when there are none.
 */
@Component({
  selector: 'app-home-drafts',
  imports: [NgTemplateOutlet, RouterLink, AmsIcon, AmsLoadError],
  templateUrl: './home-drafts.html',
  styleUrl: './home-drafts.scss',
  // Leaves no gap where it stands while there is nothing to show.
  host: { '[hidden]': '!shown()' },
})
export class HomeDrafts {
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);
  private readonly documentsApi = inject(DocumentsApiService);
  private readonly transactionsApi = inject(TransactionsApiService);
  private readonly entriesApi = inject(EntriesApiService);
  private readonly linesApi = inject(KitchenProductionApiService);
  private readonly ordersApi = inject(PurchaseOrdersApiService);
  private readonly loansApi = inject(LoansApiService);
  private readonly reconciliationsApi = inject(ReconciliationsApiService);
  private readonly mealsOutApi = inject(KitchenMealsOutApiService);
  private readonly lendingApi = inject(LendingApiService);

  private readonly has = (permission: string): boolean => this.permissions.has(permission);

  /** One read per kind, so a slow or failed one holds back nothing but itself. */
  private readonly kinds = [
    this.kind(
      [InventoryPermissions.StockEntries.View, InventoryPermissions.StockCounts.View, InventoryPermissions.OpeningBalances.View],
      0,
      (page, pageSize) => this.documentsApi.listAll({ ...MINE, page, pageSize }).pipe(map(paged)),
      documentDraft,
    ),
    this.kind([FinancePermissions.Transactions.View], 1, (page, size) => this.transactionsApi.list({ ...MINE, page, size }), transactionDraft),
    this.kind([FinancePermissions.Entries.View], 0, (page, pageSize) => this.entriesApi.list({ ...MINE, page, pageSize }).pipe(map(paged)), entryDraft),
    this.kind([KitchenPermissions.Production.View], 0, (page, pageSize) => this.linesApi.linesPage({ ...MINE, page, pageSize }).pipe(map(paged)), lineDraft),
    this.kind(PURCHASE_ORDER_READ, 0, (page, pageSize) => this.ordersApi.listPage({ ...MINE, page, pageSize }).pipe(map(paged)), (o) => purchaseOrderDraft(o, this.has)),
    // Its `status` is the display status, which refuses Draft.
    this.kind([FinancePermissions.Loans.View], 0, (page, pageSize) => this.loansApi.list({ lifecycle: 'Draft', createdByMe: true, page, pageSize }).pipe(map(paged)), loanDraft),
    this.kind([FinancePermissions.Reconciliation.View], 1, (page, size) => this.reconciliationsApi.list({ ...MINE, page, size }), reconciliationDraft),
    // Not paged: the one answer is all of it.
    this.kind([KitchenPermissions.MealDistributions.View], 0, () => this.mealsOutApi.distributions(MINE).pipe(map((items) => ({ items, totalCount: items.length }))), distributionDraft),
    this.kind([InventoryPermissions.Lending.View], 0, (page, pageSize) => this.lendingApi.lendings({ ...MINE, page, pageSize }), lendingDraft),
  ];

  protected readonly drafts = computed(() => this.kinds.flatMap((k) => k.value() ?? []).sort(newestFirst(todayCairo())));
  protected readonly newest = computed(() => this.drafts().slice(0, NEWEST));
  protected readonly rest = computed(() => this.drafts().slice(NEWEST));
  protected readonly open = signal(false);
  protected readonly failed = computed(() => this.kinds.some((k) => k.error()));
  protected readonly shown = computed(() => this.drafts().length > 0 || this.failed());

  protected readonly phone = mediaSignal(PHONE_QUERY);
  protected readonly date = formatDateOnly;
  protected readonly names: DraftNames = {
    supplier: (id) => nameOr(this.reference.canLookupSuppliers(), this.reference.suppliers().get(id)?.nameAr),
    family: (id) => nameOr(this.reference.canNameBeneficiaries(), this.reference.beneficiaries().get(id)?.fullNameAr),
    warehouse: (id) => nameOr(this.reference.canNameWarehouses(), this.reference.warehouses().get(id)?.nameAr),
  };

  constructor() {
    effect(() => {
      const onScreen = this.open() ? this.drafts() : this.newest();
      this.reference.resolveSuppliers(onScreen.flatMap((d) => d.supplierId ?? []));
      this.reference.resolveBeneficiaries(onScreen.flatMap((d) => d.familyId ?? []));
      this.reference.resolveWarehouses(onScreen.flatMap((d) => d.targetWarehouseId ?? []));
    });
  }

  protected retry(): void {
    for (const k of this.kinds) if (k.error()) k.reload();
  }

  /** The person's own drafts of one kind, read only with a permission its list accepts. The creator is checked here too: an API
   * that does not know `createdByMe` ignores it and answers with everyone's. */
  private kind<T>(views: readonly string[], firstPage: 0 | 1, read: (page: number, size: number) => Observable<PagedRows<T>>, draft: (row: T) => Draft) {
    return safeResource({
      params: () => (views.some(this.has) ? (this.permissions.employeeId() ?? undefined) : undefined),
      loader: async ({ params: me, abortSignal }) => {
        const { items } = await pageThrough((page, size) => firstValueFrom(read(page, size)), { firstPage, onPage: () => !abortSignal.aborted });
        return items.map(draft).filter((d) => d.by === me);
      },
    });
  }
}
