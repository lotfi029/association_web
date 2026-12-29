import { EnvironmentInjector, Injector, inject } from '@angular/core';
import type { PurchaseOrderWindow } from '@core/kitchen/purchase-order-window';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { windowHost } from './window-host';

/**
 * KD-N: the app root's `PURCHASE_ORDER_WINDOW` - the kitchen-store PO window (`PurchaseOrderDrawer`) created on demand over the
 * current page and destroyed when it closes or the page is left. Loaded lazily, so the PO window stays in its own chunk.
 * It is created outside the routes, so it brings the window placement of both its modules with it (association_docs#88, #241).
 */
export function purchaseOrderWindow(): PurchaseOrderWindow {
  const host = windowHost(Injector.create({ providers: [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }], parent: inject(EnvironmentInjector) }));
  const open: PurchaseOrderWindow['open'] = (poId, options) => {
    const left = host.ask();
    void import('@features/kitchen-store/drawers/purchase-order-drawer').then(({ PurchaseOrderDrawer }) => {
      if (left()) return;
      const shown = host.show(PurchaseOrderDrawer, {
        side: options?.side ?? 'kitchen', storeOptions: options?.stores ?? [], notice: options?.notice ?? null, poId, open: true,
      });
      shown.instance.changed.subscribe(() => {
        if (host.isOpen(shown)) shown.setInput('notice', null);
        options?.changed?.();
      });
      shown.instance.closed.subscribe(() => {
        host.close();
        options?.closed?.();
      });
    });
  };
  const buy: PurchaseOrderWindow['buy'] = (shortages, { stores, warehouseId, changed }) => {
    const left = host.ask();
    void import('@features/kitchen-store/drawers/new-kitchen-order').then(({ NewKitchenOrder }) => {
      if (left()) return;
      const { instance } = host.show(NewKitchenOrder, { side: 'inventory', stores, shortages, startAt: warehouseId ?? null, open: true });
      instance.closed.subscribe(() => host.close());
      instance.unsure.subscribe(() => changed?.());
      instance.created.subscribe(({ id, warehouseId: at, notice }) => {
        const store = stores.find((s) => s.id === at);
        changed?.();
        open(id, { side: store?.side, stores: store ? [store] : [], notice, changed });
      });
    });
  };
  return { open, buy };
}
