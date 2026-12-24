import { cairoDateOf } from '@core/date/date';
import type { EntryItem } from '@data/finance/models/entry.model';
import type { TransactionSummary } from '@data/finance/models/transaction.model';
import type { DocumentSummary } from '@data/inventory/models/document.model';
import type { ProductionLineSummary } from '@data/kitchen/models/kv2.model';
import type { IconName } from '@ui/icon/icon';
import { enumLabel } from '@util/enum-labels';

/** The names a stock document's row carries as ids: «—» while one is loading, undefined when the person has no way to read it. */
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
  readonly path: string;
  readonly query?: Readonly<Record<string, string>>;
}

const created = (atUtc: string) => ({ day: cairoDateOf(atUtc), at: Date.parse(atUtc) });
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

/** The day a draft is ordered by: a row that does not say when it was created counts as today's (Cairo) at the latest, so a
 * plan for next week does not stand above today's work. */
const orderDay = (d: Draft, today: string): string => (d.at === 0 && d.day > today ? today : d.day);

/** The newest day first; in one day the latest created, and a row with no time after those that have one. */
export const newestFirst =
  (today: string) =>
  (a: Draft, b: Draft): number =>
    orderDay(b, today).localeCompare(orderDay(a, today)) || b.at - a.at || b.number.localeCompare(a.number);