import type { PurchaseOrderStatus, PurchaseOrderSummary } from '@data/inventory/models/purchase-order.model';

/** Confirmed, and not all of it has arrived: what «تنتظر الاستلام» lists (the API's `awaitingReceipt`). */
export const awaitsReceipt = (status: PurchaseOrderStatus): boolean => status === 'InProgress' || status === 'PartiallyReceived';

/** association_docs#241: the day the goods are needed by (`today` is Cairo's) has passed while they are still to come. */
export function orderIsLate(o: Pick<PurchaseOrderSummary, 'status' | 'requestedDeliveryDate'>, today: string): boolean {
  return awaitsReceipt(o.status) && !!o.requestedDeliveryDate && o.requestedDeliveryDate < today;
}

/** The owner's decision of 2026-12-29: a draft whose day has passed is not red (red means «call the supplier»); it needs
 * confirming, and says so as what waits for the person does. */
export const DRAFT_LATE = 'فات موعده ولم يُؤكَّد';

export function draftIsLate(o: Pick<PurchaseOrderSummary, 'status' | 'requestedDeliveryDate'>, today: string): boolean {
  return o.status === 'Draft' && !!o.requestedDeliveryDate && o.requestedDeliveryDate < today;
}

/** «مسودات»: the drafts whose day has passed first, the longest late at the top; the others stay in the server's order. */
export function lateDraftsFirst<T extends Pick<PurchaseOrderSummary, 'status' | 'requestedDeliveryDate'>>(orders: readonly T[], today: string): readonly T[] {
  const late = orders.filter((o) => draftIsLate(o, today)).sort((a, b) => a.requestedDeliveryDate!.localeCompare(b.requestedDeliveryDate!));
  return [...late, ...orders.filter((o) => !draftIsLate(o, today))];
}

/** What an order waits for. `waitsFor` says what a draft still lacks, and that its day has passed; `do` is null when the person may
 * not do the step. */
export interface OrderStep {
  readonly do: 'confirm' | 'complete' | 'receive' | null;
  readonly label: string | null;
  readonly waitsFor: string | null;
}

/** The next step of a purchase order in the inventory's list, or null when there is none for this person. */
export function orderStep(
  o: Pick<PurchaseOrderSummary, 'status' | 'supplierId' | 'lineCount' | 'requestedDeliveryDate'>,
  may: { readonly confirm: boolean; readonly edit: boolean; readonly receive: boolean },
  today: string,
): OrderStep | null {
  if (awaitsReceipt(o.status)) return may.receive ? { do: 'receive', label: 'استلام', waitsFor: null } : null;
  if (o.status !== 'Draft') return null;
  const late = draftIsLate(o, today) ? DRAFT_LATE : null;
  const lacks = !o.supplierId ? 'اختر المورد' : o.lineCount === 0 ? 'أضف الأصناف' : null;
  const waitsFor = [late, lacks].filter(Boolean).join(' · ') || null;
  if (lacks && may.edit) return { do: 'complete', label: 'إكمال البيانات', waitsFor };
  if (!lacks && may.confirm) return { do: 'confirm', label: 'تأكيد الأمر', waitsFor };
  return waitsFor ? { do: null, label: null, waitsFor } : null;
}
