import { HttpClient } from '@angular/common/http';
import { computed, effect, inject, type Signal, untracked } from '@angular/core';
import { firstValueFrom, from } from 'rxjs';
import { number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import type { DocAction, DocumentSummary } from '@data/inventory/models/document.model';
import type { ItemSummary } from '@data/inventory/models/item.model';
import type { LendingSummary, RetirementSummary } from '@data/inventory/models/lending.model';
import type { PurchaseOrderSummary } from '@data/inventory/models/purchase-order.model';
import type { LowStockRow } from '@data/inventory/models/stock-report.model';
import { lateDraftsFirst, lateOrdersFirst, orderIsLate, orderStep } from '@data/inventory/order-step';
import { toParams } from '@data/inventory/query-params';
import { injectMayStartOrder, ORDER_STARTERS } from '@data/kitchen/purchase-order-start';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { formatDateOnly, todayCairo } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { pageThrough } from '@util/page-through';
import { safeRxResource } from '@util/safe-resource';
import { totalCount } from '@util/server-paging';
import { DOC_GATES, DOC_TYPES, docTitle, docWait, type DocNames, itemsText } from '../documents/shared/document-rules';
import { itemBuying } from '../items/item-buy';
import { itemListParams } from '../items/item-rules';
import { shortagesByItem } from '../items/item-shortage';
import { devicesText, dueText, rowSteps } from '../lending/lending-now';
import { requestSteps, requestTitle } from '../lending/retirement-rules';
import { orderSections, shortagePlaces } from './overview-tasks';

/** What the button of a row starts. */
export type Start =
  | { readonly do: 'receive-transfer'; readonly id: string }
  | { readonly do: 'return'; readonly id: string }
  | { readonly do: 'receive-order'; readonly id: string }
  | { readonly do: 'open-order'; readonly id: string }
  | { readonly do: 'buy'; readonly shortages: readonly LowStockRow[] }
  | { readonly do: 'document'; readonly id: string; readonly action: DocAction }
  | { readonly do: 'retire'; readonly request: RetirementSummary };

export interface OverviewTask {
  readonly id: string;
  readonly title: string;
  readonly meta: string;
  readonly late: boolean;
  readonly button: string;
  readonly start: Start;
}

/** A list that holds the whole section, with how many of its rows are there. */
export interface WholeList {
  readonly label: string;
  readonly count: number;
  readonly path: string;
  readonly query: Record<string, string> | null;
}

export interface OverviewSection {
  readonly key: string;
  readonly title: string;
  readonly tasks: readonly OverviewTask[];
  readonly all: readonly WholeList[];
  readonly failed: boolean;
}

export interface OverviewWork {
  /** In the order they stand on the page: `orderSections`, then the ones that could not be read. */
  readonly sections: Signal<readonly OverviewSection[]>;
  /** The first read of one of them is not here yet. */
  readonly loading: Signal<boolean>;
  buy(shortages: readonly LowStockRow[]): void;
  reload(): void;
}

/**
 * «المطلوب الآن» of «نظرة عامة» (association_docs#248): what waits for the person, in six sections. Each reads its own list, whole, and only for
 * who may act on it; a row the person has no step for is not their work, so it is left out. The steps are those of the lists themselves
 * (`docWait`, `rowSteps`, `orderStep`, `itemBuying`, `requestSteps`). The warehouse picked in the header narrows the sections whose lists it narrows:
 * the documents and lending. Call it in an injection context.
 */
export function overviewWork(): OverviewWork {
  const http = inject(HttpClient);
  const permissions = inject(PermissionService);
  const scope = inject(ScopeStore);
  const reference = inject(ReferenceStore);
  const has = (p: string): boolean => permissions.has(p);
  const { StockEntries, PurchaseOrders, Lending, Retirement, Products, Stock, Reports } = InventoryPermissions;
  const today = todayCairo();

  // ─── the reads ───────────────────────────────────────────────────────────────────────────────────────────────────────
  /** Every row of a list, for who `may` act on it, once the person's warehouses are known (they say on which rows). */
  const read = <T>(may: () => boolean, url: string, asks: () => Record<string, string | boolean>) =>
    safeRxResource({
      params: () => (may() && scope.warehouseScopeSettled() ? asks() : undefined),
      stream: ({ params }) =>
        from(
          pageThrough<T>(
            async (page, pageSize) => {
              const res = await firstValueFrom(http.get<readonly T[]>(url, { params: toParams({ ...params, page, pageSize }), observe: 'response' }));
              return { items: res.body ?? [], totalCount: totalCount(res.headers, res.body?.length ?? 0) };
            },
            { firstPage: 0 },
          ).then((all) => all.items),
        ),
    });
  const inWarehouse = (asks: Record<string, string>): Record<string, string> => {
    const warehouseId = scope.selectedWarehouseId();
    return warehouseId ? { ...asks, warehouseId } : asks;
  };

  const seesOrders = (): boolean => has(PurchaseOrders.View);
  const transfers = read<DocumentSummary>(() => has(StockEntries.View) && has(StockEntries.Receive), '/api/inventory/stock-transfers', () => inWarehouse({ status: 'InTransit' }));
  const loans = read<LendingSummary>(() => has(Lending.View) && has(Lending.Manage), '/api/inventory/lendings', () => inWarehouse({ due: 'overdue', sort: 'expected' }));
  const orders = read<PurchaseOrderSummary>(
    () => seesOrders() && (has(StockEntries.Create) || has(KitchenPermissions.Purchases.Receive)), '/api/inventory/purchase-orders', () => ({ kind: 'All', awaitingReceipt: true }));
  const drafts = read<DocumentSummary>(
    () => DOC_TYPES.some((t) => has(DOC_GATES[t].view) && (has(DOC_GATES[t].submit) || has(DOC_GATES[t].create))), '/api/inventory/documents', () => inWarehouse({ status: 'Draft' }));
  const orderDrafts = read<PurchaseOrderSummary>(() => seesOrders() && permissions.hasAny(ORDER_STARTERS), '/api/inventory/purchase-orders', () => ({ kind: 'All', status: 'Draft' }));
  const requests = read<RetirementSummary>(() => has(Retirement.Request), '/api/inventory/retirement-requests', () => inWarehouse({ status: 'Pending' }));
  // The items as their ready list has them (never a stopped one), and what each lacks in which warehouse.
  const mayBuy = (): boolean => has(Products.View) && permissions.hasAny([Stock.View, Reports.View]) && permissions.hasAny([PurchaseOrders.Manage, KitchenPermissions.Purchases.Manage]);
  const lowItems = read<ItemSummary>(mayBuy, '/api/inventory/items', () => itemListParams('low', { search: '', groupId: '', includeSubgroups: true, kind: '' }));
  const shortages = read<LowStockRow>(mayBuy, '/api/inventory/reports/low-stock', () => ({}));

  // ─── the names of the rows ───────────────────────────────────────────────────────────────────────────────────────────
  const names: DocNames = {
    warehouse: (id) => (id && reference.warehouses().get(id)?.nameAr) || '—',
    supplier: (id) => reference.suppliers().get(id)?.nameAr ?? '—',
    family: (id) => reference.beneficiaries().get(id)?.fullNameAr ?? '—',
  };
  effect(() => {
    const rows = [...(transfers.value() ?? []), ...(drafts.value() ?? [])];
    const ids = (of: (d: DocumentSummary) => (string | null)[]): string[] => [...new Set(rows.flatMap(of).filter((id): id is string => !!id))];
    untracked(() => {
      reference.resolveWarehouses(ids((d) => [d.sourceWarehouseId, d.targetWarehouseId]));
      reference.resolveSuppliers(ids((d) => [d.supplierId]));
      reference.resolveBeneficiaries(ids((d) => [d.familyId]));
    });
  });

  // ─── the rows ────────────────────────────────────────────────────────────────────────────────────────────────────────
  const said = (...parts: (string | null | undefined | false)[]): string => parts.filter(Boolean).join(' · ');
  const mayConfirm = injectMayStartOrder();
  const receivesInKitchen = (o: PurchaseOrderSummary): boolean => o.toKitchen && has(KitchenPermissions.Purchases.Receive);
  /** As on «أوامر الشراء». */
  const stepOf = (o: PurchaseOrderSummary) => {
    const operates = scope.canOperateWarehouse(o.warehouseId);
    return orderStep(o, { confirm: mayConfirm(o), edit: has(PurchaseOrders.Manage) && operates, receive: (has(StockEntries.Create) && operates) || receivesInKitchen(o) }, today);
  };

  const transferTasks = computed(() =>
    (transfers.value() ?? []).filter((d) => d.nextAction === 'receive').map((d): OverviewTask => ({
      id: d.id, title: `${names.warehouse(d.sourceWarehouseId)} إلى ${names.warehouse(d.targetWarehouseId)}`, meta: said(itemsText(d.lineCount), formatDateOnly(d.postingDate)),
      late: false, button: 'استلام', start: { do: 'receive-transfer', id: d.id },
    })),
  );
  const loanTasks = computed(() =>
    (loans.value() ?? []).filter((l) => rowSteps(l, true).length > 0).map((l): OverviewTask => ({
      id: l.id, title: l.familyNameAr ?? l.receiverName, meta: said(devicesText(l), dueText(l, today)), late: true, button: 'إرجاع', start: { do: 'return', id: l.id },
    })),
  );
  const orderTasks = computed(() => {
    return lateOrdersFirst(orders.value() ?? [], today).filter((o) => stepOf(o)?.do === 'receive').map((o): OverviewTask => {
      const late = orderIsLate(o, today);
      const on = o.requestedDeliveryDate && `${late ? 'كان موعده' : 'مطلوب قبل'} ${formatDateOnly(o.requestedDeliveryDate)}`;
      return {
        id: o.id, title: o.supplierNameAr ?? 'بلا مورد', meta: said(itemsText(o.lineCount), on), late, button: 'استلام',
        // The window of a kitchen's order receives in its rows.
        start: { do: receivesInKitchen(o) ? 'open-order' : 'receive-order', id: o.id },
      };
    });
  });
  const buying = itemBuying(() => shortages.value() ?? [], () => reload());
  const lowTasks = computed(() => {
    const byItem = shortagesByItem(shortages.value() ?? []);
    return (lowItems.value() ?? []).flatMap((i): OverviewTask[] => {
      const all = byItem.get(i.id) ?? [];
      const mine = buying.buyable(all);
      return mine.length ? [{ id: i.id, title: i.nameAr, meta: shortagePlaces(all, number), late: false, button: 'شراء', start: { do: 'buy', shortages: mine } }] : [];
    });
  });
  const draftTasks = computed(() =>
    (drafts.value() ?? []).flatMap((d): OverviewTask[] => {
      const step = docWait(d)?.step;
      return step ? [{
        id: d.id, title: docTitle(d, names), meta: d.blockedReason ?? said(itemsText(d.lineCount), formatDateOnly(d.postingDate)), late: false, button: step.label,
        start: { do: 'document', id: d.id, action: step.action },
      }] : [];
    }),
  );
  // A draft order past its day is not red (the owner, 2026-12-29): it says so in words, and comes before the other drafts of orders.
  const orderDraftTasks = computed(() =>
    lateDraftsFirst(orderDrafts.value() ?? [], today).flatMap((o): OverviewTask[] => {
      const step = stepOf(o);
      return step?.do ? [{
        id: o.id, title: `أمر شراء: ${o.supplierNameAr ?? 'بلا مورد'}`, meta: step.waitsFor ?? itemsText(o.lineCount), late: false, button: step.label ?? '',
        start: { do: 'open-order', id: o.id },
      }] : [];
    }),
  );
  const requestTasks = computed(() =>
    (requests.value() ?? []).filter((r) => requestSteps(r, true).retire).map((r): OverviewTask => ({
      id: r.id, title: requestTitle(r), meta: said(enumLabel('retirementReason', r.reason), r.details), late: false, button: 'تكهين', start: { do: 'retire', request: r },
    })),
  );

  // ─── the sections ────────────────────────────────────────────────────────────────────────────────────────────────────
  const reads = [transfers, loans, orders, lowItems, shortages, drafts, orderDrafts, requests];
  const sections = computed<readonly OverviewSection[]>(() => {
    const section = (key: string, title: string, tasks: readonly OverviewTask[], of: readonly { error(): unknown }[], path: string, query: Record<string, string> | null): OverviewSection =>
      ({ key, title, tasks, failed: of.some((r) => !!r.error()), all: [{ label: 'عرض الكل', count: tasks.length, path, query }] });
    const [documents, ofOrders] = [draftTasks(), orderDraftTasks()];
    const draftLists: readonly WholeList[] = [
      { label: 'عرض المستندات', count: documents.length, path: '/inventory/documents', query: { tab: 'all', status: 'Draft' } },
      { label: 'عرض أوامر الشراء', count: ofOrders.length, path: '/inventory/purchase-orders', query: { list: 'drafts' } },
    ];
    // The drafts are in two lists; with only one of them in use it is «عرض الكل» as everywhere.
    const used = draftLists.filter((l) => l.count > 0);
    const all = [
      section('transfers', 'تحويلات تنتظر الاستلام', transferTasks(), [transfers], '/inventory/documents', { tab: 'st', status: 'InTransit' }),
      section('loans', 'إعارات متأخرة', loanTasks(), [loans], '/inventory/lending', { tab: 'lendings', due: 'overdue' }),
      section('orders', 'أوامر شراء تنتظر الاستلام', orderTasks(), [orders], '/inventory/purchase-orders', null),
      section('low', 'أصناف تحت حد الطلب', lowTasks(), [lowItems, shortages], '/inventory/items', { list: 'low' }),
      {
        ...section('drafts', 'مسودات لم تُنفَّذ', [...documents, ...ofOrders], [drafts, orderDrafts], '', null),
        all: used.length === 1 ? used.map((l) => ({ ...l, label: 'عرض الكل' })) : used,
      },
      section('retirement', 'طلبات تكهين', requestTasks(), [requests], '/inventory/lending', { tab: 'retirement' }),
    ];
    return [...orderSections(all), ...all.filter((s) => s.failed && !s.tasks.length)];
  });
  const loading = computed(() => !scope.warehouseScopeSettled() || reads.some((r) => r.isLoading() && r.value() === undefined && !r.error()));
  const reload = (): void => reads.forEach((r) => void r.reload());

  return { sections, loading, buy: (rows) => buying.buy(rows), reload };
}
