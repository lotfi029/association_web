import type { ParamMap } from '@angular/router';
import type { PurchaseOrderFilters, PurchaseOrderStatus } from '@data/inventory/models/purchase-order.model';

export type OrderList = 'waiting' | 'drafts' | 'all';

export const ORDER_STATUSES: readonly PurchaseOrderStatus[] = ['Draft', 'InProgress', 'PartiallyReceived', 'Received', 'ClosedShort', 'Cancelled'];

/** What narrows the inventory's purchase orders. All of it is in the address, so a reload and a link of another page give the same list. */
export interface OrderFilters {
  readonly list: OrderList;
  readonly q: string;
  readonly status: PurchaseOrderStatus | '';
  /** The days the order was written on. */
  readonly from: string;
  readonly to: string;
  readonly warehouseId: string;
  readonly supplierId: string;
  /** The orders with a line of this item or of one of its variants (opened from the item's «الحركات»). */
  readonly itemId: string;
}

export const NO_FILTERS: OrderFilters = { list: 'waiting', q: '', status: '', from: '', to: '', warehouseId: '', supplierId: '', itemId: '' };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The page opens on what waits for receipt; a link that names a status, a supplier or an item means all of theirs. */
const opensOn = (f: Pick<OrderFilters, 'status' | 'supplierId' | 'itemId'>): OrderList => (f.status || f.supplierId || f.itemId ? 'all' : 'waiting');

export function readFilters(query: Pick<ParamMap, 'get'>): OrderFilters {
  const text = (key: string): string => (query.get(key) ?? '').trim();
  const day = (key: string): string => (DAY.test(text(key)) ? text(key) : '');
  const f = {
    q: text('q'), status: ORDER_STATUSES.find((s) => s === text('status')) ?? ('' as const), from: day('from'), to: day('to'),
    warehouseId: text('warehouseId'), supplierId: text('supplierId'), itemId: text('itemId'),
  };
  const asked = (['waiting', 'drafts', 'all'] as const).find((l) => l === text('list'));
  // One status is looked for among all the orders.
  return { ...f, list: f.status ? 'all' : (asked ?? opensOn(f)) };
}

/** As the address keeps them: nothing for what is not chosen. */
export function addressOf({ list, ...rest }: OrderFilters): Record<string, string | null> {
  return { ...Object.fromEntries(Object.entries(rest).map(([key, value]) => [key, value || null])), list: list === opensOn(rest) ? null : list };
}

/** As the API reads them, for the list they name. */
export function wireOf({ list, q, status, from, to, ...ids }: OrderFilters): PurchaseOrderFilters {
  // The earlier day first: the API refuses an end before its start.
  const [first, last] = from && to && from > to ? [to, from] : [from, to];
  const holds: PurchaseOrderFilters = list === 'waiting' ? { awaitingReceipt: true } : list === 'drafts' ? { status: 'Draft' } : { status };
  return { kind: 'All', search: q, from: first, to: last, ...ids, ...holds };
}
