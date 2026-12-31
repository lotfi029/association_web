import type { HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { firstValueFrom, map, type Observable } from 'rxjs';
import { PURCHASE_ORDER_READ } from '@core/nav/record-pages';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions, InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import { LoansApiService } from '@data/finance/loans-api.service';
import { ReconciliationsApiService } from '@data/finance/reconciliations-api.service';
import { TransactionsApiService } from '@data/finance/transactions-api.service';
import { DocumentsApiService } from '@data/inventory/documents-api.service';
import { LendingApiService } from '@data/inventory/lending-api.service';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import { KitchenMealsOutApiService } from '@data/kitchen/kitchen-meals-out-api.service';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import { type PagedRows, pageThrough } from '@util/page-through';
import { totalCount } from '@util/server-paging';
import {
  distributionDraft,
  type Draft,
  documentDraft,
  lendingDraft,
  lineDraft,
  loanDraft,
  purchaseOrderDraft,
  reconciliationDraft,
  transactionDraft,
} from './draft';

/** What every list is asked for (a loan says «draft» in a filter of its own). */
const MINE = { status: 'Draft', createdByMe: true } as const;

const paged = <T>(r: HttpResponse<readonly T[]>): PagedRows<T> => ({ items: r.body ?? [], totalCount: totalCount(r.headers, r.body?.length ?? 0) });

/** The person's own drafts of one kind of document. */
export interface DraftKind {
  /** With a permission its list accepts. */
  readonly mayRead: () => boolean;
  /** Every one of theirs; `wanted` is asked after each page, and false stops the reading. */
  readonly read: (me: string, wanted: () => boolean) => Promise<readonly Draft[]>;
}

/** The eight kinds of «أكمل ما بدأته», one read for each, so a slow or failed one holds back nothing but itself. Call it in an injection
 * context. */
export function draftKinds(): readonly DraftKind[] {
  const permissions = inject(PermissionService);
  const documentsApi = inject(DocumentsApiService);
  const transactionsApi = inject(TransactionsApiService);
  const linesApi = inject(KitchenProductionApiService);
  const ordersApi = inject(PurchaseOrdersApiService);
  const loansApi = inject(LoansApiService);
  const reconciliationsApi = inject(ReconciliationsApiService);
  const mealsOutApi = inject(KitchenMealsOutApiService);
  const lendingApi = inject(LendingApiService);
  const has = (permission: string): boolean => permissions.has(permission);

  /** The creator is checked here too: an API that does not know `createdByMe` ignores it and answers with everyone's. */
  const kind = <T>(views: readonly string[], firstPage: 0 | 1, read: (page: number, size: number) => Observable<PagedRows<T>>, draft: (row: T) => Draft): DraftKind => ({
    mayRead: () => views.some(has),
    read: async (me, wanted) => {
      const { items } = await pageThrough((page, size) => firstValueFrom(read(page, size)), { firstPage, onPage: wanted });
      return items.map(draft).filter((d) => d.by === me);
    },
  });

  return [
    kind(
      [InventoryPermissions.StockEntries.View, InventoryPermissions.StockCounts.View, InventoryPermissions.OpeningBalances.View],
      0,
      (page, pageSize) => documentsApi.listAll({ ...MINE, page, pageSize }).pipe(map(paged)),
      documentDraft,
    ),
    kind([FinancePermissions.Transactions.View], 1, (page, size) => transactionsApi.list({ ...MINE, page, size }), transactionDraft),
    kind([KitchenPermissions.Production.View], 0, (page, pageSize) => linesApi.linesPage({ ...MINE, page, pageSize }).pipe(map(paged)), lineDraft),
    kind(PURCHASE_ORDER_READ, 0, (page, pageSize) => ordersApi.listPage({ ...MINE, page, pageSize }).pipe(map(paged)), (o) => purchaseOrderDraft(o, has)),
    // Its `status` is the display status, which refuses Draft.
    kind([FinancePermissions.Loans.View], 0, (page, pageSize) => loansApi.list({ lifecycle: 'Draft', createdByMe: true, page, pageSize }).pipe(map(paged)), loanDraft),
    kind([FinancePermissions.Reconciliation.View], 1, (page, size) => reconciliationsApi.list({ ...MINE, page, size }), reconciliationDraft),
    // Not paged: the one answer is all of it.
    kind([KitchenPermissions.MealDistributions.View], 0, () => mealsOutApi.distributions(MINE).pipe(map((items) => ({ items, totalCount: items.length }))), distributionDraft),
    kind([InventoryPermissions.Lending.View], 0, (page, pageSize) => lendingApi.lendings({ ...MINE, page, pageSize }), lendingDraft),
  ];
}

/** Why a read that worked has nothing to say. */
const NOT_HERE = new Error('not a draft of this kind');

/** Finds one of the person's own drafts by its id alone, whatever its kind (a notification knows no more, association_docs#303): null when
 * it is a draft of theirs no more. It throws only when a read failed and none of the others has it. Call it in an injection context. */
export function draftFinder(): (id: string) => Promise<Draft | null> {
  const permissions = inject(PermissionService);
  const kinds = draftKinds();
  return async (id) => {
    const me = permissions.employeeId();
    if (!me) return null;
    let found: Draft | null = null;
    const reads = kinds
      .filter((k) => k.mayRead())
      .map(async (k) => {
        const draft = (await k.read(me, () => !found)).find((d) => d.id === id);
        if (!draft) throw NOT_HERE;
        found = draft;
        return draft;
      });
    try {
      return await Promise.any(reads);
    } catch (error: unknown) {
      const failure = (error as AggregateError).errors.find((e: unknown) => e !== NOT_HERE);
      if (failure) throw failure;
      return null;
    }
  };
}
