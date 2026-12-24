import type { PurchaseOrderWindow } from '@core/kitchen/purchase-order-window';
import { windowHost } from './window-host';

/**
 * KD-N: the app root's `PURCHASE_ORDER_WINDOW` - the kitchen-store PO window (`PurchaseOrderDrawer`) created on demand over the
 * current page and destroyed when it closes or the page is left. Loaded lazily, so the PO window stays in its own chunk.
 */
export function purchaseOrderWindow(): PurchaseOrderWindow {
  const host = windowHost();
  return {
    open(poId, options) {
      const left = host.ask();
      void import('@features/kitchen-store/drawers/purchase-order-drawer').then(({ PurchaseOrderDrawer }) => {
        if (left()) return;
        const { instance } = host.show(PurchaseOrderDrawer, { side: options?.side ?? 'kitchen', storeOptions: options?.stores ?? [], poId, open: true });
        instance.changed.subscribe(() => options?.changed?.());
        instance.closed.subscribe(() => {
          host.close();
          options?.closed?.();
        });
      });
    },
  };
}
