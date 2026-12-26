import { cairoDateOf } from '@core/date/date';
import { kitchenOrderPageLink, recordPageLink } from '@core/nav/record-pages';
import { InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import type { EntryItem } from '@data/finance/models/entry.model';
import type { LoanListItem } from '@data/finance/models/loan.model';
import type { ReconciliationSummary } from '@data/finance/models/reconciliation.model';
import type { TransactionSummary } from '@data/finance/models/transaction.model';
import type { DocumentSummary } from '@data/inventory/models/document.model';
import type { LendingSummary } from '@data/inventory/models/lending.model';
import type { PurchaseOrderSummary } from '@data/inventory/models/purchase-order.model';
import type { MealDistributionSummary, ProductionLineSummary } from '@data/kitchen/models/kv2.model';
import { mayStartOrder } from '@data/kitchen/purchase-order-start';
import { recipientText } from '@data/kitchen/recipient-text';
import type { IconName } from '@ui/icon/icon';
import { enumLabel } from '@util/enum-labels';

/** The names a row carries as ids: «—» while one is loading, undefined when the person has no way to read it. */
export interface DraftNames {
  readonly supplier: (id: string) => string | undefined;
  readonly family: (id: string) => string | undefined;
  readonly warehouse: (id: string) => string | undefined;
}

/** One unfinished document, whatever its module. */
export interface Draft {
  readonly id: string;
  /** The employee who created it; null when the system did. */
  readonly by: string | null;
  readonly number: string;
  readonly icon: IconName;
  /** The day it shows: when it was created, else the document's own date. `newestFirst` orders by it. */
  readonly day: string;
  /** When it was created, in ms; 0 for a kind whose row does not say. */
  readonly at: number;
  readonly title: (names: DraftNames) => string;
  /** The names the title needs, asked for by id: not everyone has the whole lists. */
  readonly supplierId?: string | null;
  readonly familyId?: string | null;
  readonly targetWarehouseId?: string | null;
  /** Null only for a purchase order whose page the person may not open; its list never answers such a person. */
  readonly path: string | null;
  readonly query?: Readonly<Record<string, string>>;
}

const created = (atUtc: string) => ({ day: cairoDateOf(atUtc), at: Date.parse(atUtc) });
/** For a row that may come without the time it was created: then its own date. */
const createdOr = (atUtc: string | null | undefined, ownDate: string) => (atUtc ? created(atUtc) : { day: ownDate, at: 0 });
const named = (kind: string, detail: string | null | undefined): string => (detail?.trim() ? `${kind}: ${detail.trim()}` : kind);

function documentTitle(d: DocumentSummary, names: DraftNames): string {
  const supplier = d.supplierId ? names.supplier(d.supplierId) : undefined;
  const family = d.familyId ? names.family(d.familyId) : undefined;
  const target = d.targetWarehouseId ? names.warehouse(d.targetWarehouseId) : undefined;
  switch (d.docType) {
    case 'StockIssue':
      if (d.isReturn) return family ? `مرتجع صرف من ${family}` : named('مرتجع صرف', d.reason);
      if (d.issueTo === 'Family') return family ? `صرف إلى ${family}` : 'صرف لأسرة';
      if (d.issueTo === 'Sponsor') return named('صرف لكفيل', supplier);
      if (d.issueTo === 'Kitchen') return 'صرف للمطبخ';
      return named('صرف لاستخدام داخلي', d.reason);
    case 'PurchaseReceipt':
      if (d.isReturn) return named('مرتجع للمورد', supplier);
      return named(d.receiptKind === 'Donation' ? 'استلام تبرع عيني' : 'استلام مشتريات', supplier);
    case 'StockTransfer':
      return target ? `تحويل أصناف إلى ${target}` : 'تحويل أصناف';
    case 'StockAdjustment':
      return named('تسوية مخزون', d.reason);
    case 'OpeningBalance':
      return named('رصيد أول المدة', target);
  }
}

export const documentDraft = (d: DocumentSummary): Draft => ({
  id: d.id,
  by: d.createdByEmployeeId,
  number: d.number,
  icon: 'package',
  ...created(d.createdAtUtc),
  title: (names) => documentTitle(d, names),
  supplierId: d.supplierId,
  familyId: d.familyId,
  targetWarehouseId: d.targetWarehouseId,
  // Its own page: the list's window shows a draft but cannot edit it.
  path: `/inventory/documents/${d.id}`,
});

export const transactionDraft = (t: TransactionSummary): Draft => ({
  id: t.id,
  by: t.isSystemGenerated ? null : t.createdBy,
  number: t.number,
  icon: 'wallet',
  ...created(t.createdAtUtc),
  title: () => named(enumLabel('transactionType', t.type), t.notes),
  path: '/finance/transactions',
  query: { tab: 'register', open: t.id },
});

export const entryDraft = (e: EntryItem): Draft => ({
  id: e.id,
  by: e.isSystemGenerated ? null : e.createdBy,
  number: e.number,
  icon: 'wallet',
  day: e.date,
  at: 0,
  title: () => named('تسوية مالية', e.description),
  path: '/finance/transactions',
  query: { tab: 'entries', open: e.id },
});

export const lineDraft = (l: ProductionLineSummary): Draft => ({
  id: l.id,
  by: l.createdByEmployeeId,
  number: l.number,
  icon: 'chef',
  day: l.plannedDate,
  at: 0,
  title: () => named('بند إنتاج', l.displayNameAr ?? l.nameAr ?? l.mealNameAr),
  path: `/kitchen/lines/${l.id}`,
});

/** Whether the draft can be finished on the kitchen's page and not on the inventory's: there it is edited by who manages the
 * kitchen's orders when it is for the kitchen, and started as `mayStartOrder` says (the inventory's own part of it left out). */
const finishedInKitchen = (o: PurchaseOrderSummary, has: (permission: string) => boolean): boolean =>
  !has(InventoryPermissions.PurchaseOrders.Manage) && ((o.toKitchen && has(KitchenPermissions.Purchases.Manage)) || mayStartOrder(o, has, () => false));

function purchaseOrderPath(o: PurchaseOrderSummary, has: (permission: string) => boolean): string | null {
  const kitchen = kitchenOrderPageLink(o.id, has);
  const inventory = recordPageLink('poInventory', o.id, has);
  return finishedInKitchen(o, has) ? (kitchen ?? inventory) : (inventory ?? kitchen);
}

/** With no supplier yet, its warehouse tells it from the others. */
export const purchaseOrderDraft = (o: PurchaseOrderSummary, has: (permission: string) => boolean): Draft => ({
  id: o.id,
  by: o.createdByEmployeeId ?? null,
  number: o.number,
  icon: 'package',
  ...created(o.createdAtUtc),
  title: () => named('أمر شراء', o.supplierNameAr ?? o.warehouseNameAr),
  path: purchaseOrderPath(o, has),
});

export const loanDraft = (l: LoanListItem): Draft => ({
  id: l.id,
  by: l.createdBy ?? null,
  number: l.number,
  icon: 'wallet',
  ...createdOr(l.createdAtUtc, l.registrationDate),
  title: () => named('قرض حسن', l.borrowerName),
  path: `/finance/loans/${l.id}`,
});

export const reconciliationDraft = (r: ReconciliationSummary): Draft => ({
  id: r.id,
  by: r.createdBy ?? null,
  number: r.number,
  icon: 'wallet',
  ...created(r.createdAtUtc),
  title: () => named(enumLabel('reconciliationKind', r.kind), r.accountNameAr),
  path: '/finance/accounts',
  query: { tab: 'reconciliations', open: r.id },
});

export const distributionDraft = (d: MealDistributionSummary): Draft => ({
  id: d.id,
  by: d.createdByEmployeeId ?? null,
  number: d.number,
  icon: 'chef',
  ...createdOr(d.createdAtUtc, d.plannedDate),
  title: (names) => named('صرف وجبات', recipientText(d, (id) => names.family(id) ?? null)),
  // The one family `recipientText` names.
  familyId: d.mode === 'Beneficiaries' ? d.lines.find((l) => l.familyId)?.familyId : null,
  path: `/kitchen/meal-distributions/${d.id}`,
});

/** Named by its receiver, never by its purpose: that may be health data. */
export const lendingDraft = (l: LendingSummary): Draft => ({
  id: l.id,
  by: l.createdByEmployeeId ?? null,
  number: l.number,
  icon: 'package',
  ...createdOr(l.createdAtUtc, l.lentOn),
  title: () => named('إعارة', l.receiverName),
  path: '/inventory/lending',
  query: { tab: 'lendings', open: l.id },
});

/** The day a draft is ordered by: a row that does not say when it was created counts as today's (Cairo) at the latest, so a
 * plan for next week does not stand above today's work. */
const orderDay = (d: Draft, today: string): string => (d.at === 0 && d.day > today ? today : d.day);

/** The newest day first; in one day the latest created, and a row with no time after those that have one. */
export const newestFirst =
  (today: string) =>
  (a: Draft, b: Draft): number =>
    orderDay(b, today).localeCompare(orderDay(a, today)) || b.at - a.at || b.number.localeCompare(a.number);