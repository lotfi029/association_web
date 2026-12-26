import type { MaterialRequestSummary } from '@data/kitchen/models/kv2.model';

/** A purchase as it was sent, for telling it later among the line's requests. */
export interface SentPurchase {
  /** How much of each item, in its stock unit: the unit the requests are in. Null when a unit's factor is not known. */
  readonly stock: ReadonlyMap<string, number> | null;
  /** The draft order it was added to; null = a new order. */
  readonly orderId: string | null;
  /** How much that draft held as it was sent. */
  readonly alreadyOrdered: number;
}

/**
 * The request of the line that a sent purchase made, if it is there. The API writes the request together with the purchase, so
 * it is one that was not `known` as the purchase was sent, and it carries the same items and quantities and nothing else.
 */
export function madeByPurchase(sent: SentPurchase, known: ReadonlySet<string>, requests: readonly MaterialRequestSummary[]): MaterialRequestSummary | undefined {
  const { stock, orderId } = sent;
  if (!stock) return undefined;
  return requests.find((r) => {
    if (known.has(r.id) || !r.purchaseOrderId || (orderId && r.purchaseOrderId !== orderId)) return false;
    const bought = r.lines.filter((l) => l.purchaseQty > 0);
    return bought.length === stock.size && bought.every((l) => Math.abs(l.purchaseQty - (stock.get(l.itemId) ?? 0)) < 0.001);
  });
}
