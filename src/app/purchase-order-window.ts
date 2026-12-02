import { ApplicationRef, EnvironmentInjector, createComponent, inject, type ComponentRef } from '@angular/core';
import type { PurchaseOrderWindow } from '@core/kitchen/purchase-order-window';

/**
 * KD-N: the app root's `PURCHASE_ORDER_WINDOW` - the kitchen-store PO window (`PurchaseOrderDrawer`, kitchen side) created on
 * demand over the current page and destroyed when it closes. Loaded lazily, so the PO window stays in its own chunk.
 */
export function purchaseOrderWindow(): PurchaseOrderWindow {
  const appRef = inject(ApplicationRef);
  const injector = inject(EnvironmentInjector);
  let current: ComponentRef<unknown> | null = null;
  const close = () => {
    if (!current) return;
    appRef.detachView(current.hostView);
    current.destroy();
    current = null;
  };
  return {
    open(poId, handlers) {
      void import('@features/kitchen-store/drawers/purchase-order-drawer').then(({ PurchaseOrderDrawer }) => {
        close();
        const ref = createComponent(PurchaseOrderDrawer, { environmentInjector: injector });
        ref.setInput('side', 'kitchen');
        ref.setInput('poId', poId);
        ref.setInput('open', true);
        ref.instance.changed.subscribe(() => handlers?.changed?.());
        ref.instance.closed.subscribe(() => {
          close();
          handlers?.closed?.();
        });
        appRef.attachView(ref.hostView);
        document.body.appendChild(ref.location.nativeElement as HTMLElement);
        current = ref;
      });
    },
  };
}
