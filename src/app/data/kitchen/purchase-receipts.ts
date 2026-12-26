import { Injectable, inject } from '@angular/core';
import { number } from '@core/format/format';
import { ReferenceStore } from '@data/reference/reference-store';
import { KitchenProductionApiService } from './kitchen-production-api.service';
import type { ReceivePurchaseRequest, ReceiveTransferResult } from './models/kv2.model';

/** A purchase order's line as `GET /api/inventory/purchase-orders/{id}` sends it: what receiving needs of it. */
interface OrderedLine {
  readonly id: string;
  readonly productId: string;
  readonly productNameAr: string | null;
  readonly quantity: number;
  readonly receivedQuantity: number;
  readonly estimatedUnitCost?: number | null;
  readonly uomId?: string | null;
  readonly conversionFactor?: number | null;
}

/**
 * Receiving a purchase order into the kitchen, the same from the order's own window and from inside a production line: the
 * rows `ams-receive-rows` shows, and sending what its `read()` gives. The receipt and the supplier's invoice are one call
 * and one transaction in the API: a refused file refuses the receipt too, so there is never a receipt without its invoice.
 */
@Injectable({ providedIn: 'root' })
export class PurchaseReceipts {
  private readonly api = inject(KitchenProductionApiService);
  private readonly reference = inject(ReferenceStore);

  remaining(line: OrderedLine): number {
    return Math.max(0, Math.round((line.quantity - line.receivedQuantity) * 1000) / 1000);
  }

  /** A line's unit, «× factor» when it isn't the stock unit (AF-9). */
  unitName(line: OrderedLine): string {
    const name = line.uomId ? (this.reference.units().get(line.uomId)?.nameAr ?? '—') : '—';
    return line.conversionFactor && line.conversionFactor !== 1 ? `${name} (× ${number(line.conversionFactor)})` : name;
  }

  /** What is still to arrive, each with the price known before the invoice. */
  rows(lines: readonly OrderedLine[]) {
    return lines
      .filter((line) => this.remaining(line) > 0)
      .map((line) => ({
        id: line.id,
        nameAr: line.productNameAr ?? this.reference.items().get(line.productId)?.nameAr ?? '—',
        unitAr: this.unitName(line),
        remaining: this.remaining(line),
        price: line.estimatedUnitCost ?? null,
      }));
  }

  send(orderId: string, entry: { readonly request: ReceivePurchaseRequest; readonly invoice: File | null }, key: string) {
    return this.api.receivePurchase(orderId, entry.request, entry.invoice, key);
  }

  /** The order shows a receipt that was sent: each of its lines has grown, since `before`, by all that was sent for it. */
  shows({ lines }: ReceivePurchaseRequest, before: readonly OrderedLine[], now: readonly OrderedLine[]): boolean {
    const received = (order: readonly OrderedLine[], id: string) => order.find((line) => line.id === id)?.receivedQuantity ?? 0;
    return lines.every(({ purchaseOrderLineId: id, qty }) => received(now, id) - received(before, id) > qty - 0.0005);
  }

  doneText(receipt: ReceiveTransferResult): string {
    return `استُلم في مخزن المطبخ بالإذن ${receipt.number}.`;
  }
}
