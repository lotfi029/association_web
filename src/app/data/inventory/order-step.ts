import type { PurchaseOrderStatus, PurchaseOrderSummary } from './models/purchase-order.model';

/** Confirmed, and not all of it has arrived: what «تنتظر الاستلام» lists (the API's `awaitingReceipt`). */
export const awaitsReceipt = (status: PurchaseOrderStatus): boolean => status === 'InProgress' || status === 'PartiallyReceived';

/** association_docs#241, #297: the day the goods are needed by has passed while they are still to come. The API says so, for its
 * notifications go by the same rule; with one from before it the day decides (`today` is Cairo's). */
export const orderIsLate = (o: Dated, today: string): boolean => o.isLate ?? (awaitsReceipt(o.status) && !!o.requestedDeliveryDate && o.requestedDeliveryDate < today);

/** The address of the receipt that is filled with what is left of an order (`/inventory/documents/new`). */
export const receiptOfOrder = (purchaseOrderId: string) => ({ type: 'PurchaseReceipt', receiptKind: 'Purchase', purchaseOrderId });

/** The owner's decision of 2026-12-29: a draft whose day has passed is not red (red means «call the supplier»); it needs
 * confirming, and says so as what waits for the person does. */
export const DRAFT_LATE = 'فات موعده ولم يُؤكَّد';

export function draftIsLate(o: Pick<PurchaseOrderSummary, 'status' | 'requestedDeliveryDate'>, today: string): boolean {
  return o.status === 'Draft' && !!o.requestedDeliveryDate && o.requestedDeliveryDate < today;
}

type Dated = Pick<PurchaseOrderSummary, 'status' | 'requestedDeliveryDate' | 'isLate'>;
/** Those that are late first, the longest late at the top; the others stay in the server's order. */
function lateFirst<T extends Dated>(orders: readonly T[], isLate: (o: T) => boolean): readonly T[] {
  const late = orders.filter(isLate).sort((a, b) => a.requestedDeliveryDate!.localeCompare(b.requestedDeliveryDate!));
  return [...late, ...orders.filter((o) => !isLate(o))];
}
/** «مسودات»: the drafts whose day has passed first. */
export const lateDraftsFirst = <T extends Dated>(orders: readonly T[], today: string): readonly T[] => lateFirst(orders, (o) => draftIsLate(o, today));
/** «أوامر شراء تنتظر الاستلام» of «نظرة عامة»: the orders to call about first. */
export const lateOrdersFirst = <T extends Dated>(orders: readonly T[], today: string): readonly T[] => lateFirst(orders, (o) => orderIsLate(o, today));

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
