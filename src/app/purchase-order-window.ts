import { ApplicationRef, EnvironmentInjector, createComponent, inject, type ComponentRef } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import type { PurchaseOrderWindow } from '@core/kitchen/purchase-order-window';

/**
 * KD-N: the app root's `PURCHASE_ORDER_WINDOW` - the kitchen-store PO window (`PurchaseOrderDrawer`) created on demand over the
 * current page and destroyed when it closes or the page is left. Loaded lazily, so the PO window stays in its own chunk.
 */
export function purchaseOrderWindow(): PurchaseOrderWindow {
  const appRef = inject(ApplicationRef);
  const injector = inject(EnvironmentInjector);
  let current: ComponentRef<unknown> | null = null;
  /** Counts what was asked for: a window still loading when another is opened, or the page is left, never appears. */
  let asked = 0;
  const close = () => {
    asked++;
    if (!current) return;
    appRef.detachView(current.hostView);
    current.destroy();
    current = null;
  };
  inject(Router).events.subscribe((event) => {
    if (event instanceof NavigationStart) close();
  });
  return {
    open(poId, options) {
      close();
      const mine = asked;
      void import('@features/kitchen-store/drawers/purchase-order-drawer').then(({ PurchaseOrderDrawer }) => {
        if (mine !== asked) return;
        const ref = createComponent(PurchaseOrderDrawer, { environmentInjector: injector });
        ref.setInput('side', options?.side ?? 'kitchen');
        ref.setInput('storeOptions', options?.stores ?? []);
        ref.setInput('poId', poId);
        ref.setInput('open', true);
        ref.instance.changed.subscribe(() => options?.changed?.());
        ref.instance.closed.subscribe(() => {
          close();
          options?.closed?.();
        });
        appRef.attachView(ref.hostView);
        document.body.appendChild(ref.location.nativeElement as HTMLElement);
        current = ref;
      });
    },
  };
}
