import type { PurchaseOrderStatus, PurchaseOrderSummary } from '@data/inventory/models/purchase-order.model';

/** Confirmed, and not all of it has arrived: what «تنتظر الاستلام» lists (the API's `awaitingReceipt`). */
export const awaitsReceipt = (status: PurchaseOrderStatus): boolean => status === 'InProgress' || status === 'PartiallyReceived';

/** association_docs#241: the day the goods are needed by (`today` is Cairo's) has passed while they are still to come. */
export function orderIsLate(o: Pick<PurchaseOrderSummary, 'status' | 'requestedDeliveryDate'>, today: string): boolean {
  return awaitsReceipt(o.status) && !!o.requestedDeliveryDate && o.requestedDeliveryDate < today;
}

/** What an order waits for. `waitsFor` says what a draft still lacks; `do` is null when the person may not do the step. */
export interface OrderStep {
  readonly do: 'confirm' | 'complete' | 'receive' | null;
  readonly label: string | null;
  readonly waitsFor: string | null;
}

/** The next step of a purchase order in the inventory's list, or null when there is none for this person. */
export function orderStep(
  o: Pick<PurchaseOrderSummary, 'status' | 'supplierId' | 'lineCount'>,
  may: { readonly confirm: boolean; readonly edit: boolean; readonly receive: boolean },
): OrderStep | null {
  if (awaitsReceipt(o.status)) return may.receive ? { do: 'receive', label: 'استلام', waitsFor: null } : null;
  if (o.status !== 'Draft') return null;
  const lacks = !o.supplierId ? 'اختر المورد' : o.lineCount === 0 ? 'أضف الأصناف' : null;
  if (lacks) return may.edit ? { do: 'complete', label: 'إكمال البيانات', waitsFor: lacks } : { do: null, label: null, waitsFor: lacks };
  return may.confirm ? { do: 'confirm', label: 'تأكيد الأمر', waitsFor: null } : null;
}
