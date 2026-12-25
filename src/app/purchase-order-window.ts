import { EnvironmentInjector, Injector, inject } from '@angular/core';
import type { PurchaseOrderWindow } from '@core/kitchen/purchase-order-window';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { windowHost } from './window-host';

/**
 * KD-N: the app root's `PURCHASE_ORDER_WINDOW` - the kitchen-store PO window (`PurchaseOrderDrawer`) created on demand over the
 * current page and destroyed when it closes or the page is left. Loaded lazily, so the PO window stays in its own chunk.
 * It is created outside the routes, so a kitchen order brings the kitchen's window placement with it (association_docs#88).
 */
export function purchaseOrderWindow(): PurchaseOrderWindow {
  const host = windowHost();
  const kitchen = Injector.create({ providers: [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }], parent: inject(EnvironmentInjector) });
  return {
    open(poId, options) {
      const left = host.ask();
      void import('@features/kitchen-store/drawers/purchase-order-drawer').then(({ PurchaseOrderDrawer }) => {
        if (left()) return;
        const side = options?.side ?? 'kitchen';
        const { instance } = host.show(PurchaseOrderDrawer, { side, storeOptions: options?.stores ?? [], poId, open: true }, side === 'kitchen' ? kitchen : undefined);
        instance.changed.subscribe(() => options?.changed?.());
        instance.closed.subscribe(() => {
          host.close();
          options?.closed?.();
        });
      });
    },
  };
}
