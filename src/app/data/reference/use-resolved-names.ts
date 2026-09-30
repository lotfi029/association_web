import { Signal, effect, inject } from '@angular/core';
import { ReferenceStore } from './reference-store';

type ResolvableKind = 'product' | 'warehouse' | 'beneficiary' | 'supplier' | 'employee';

/** M9 F1/R1: every Kitchen list/drawer that renders a product/warehouse/beneficiary name off a raw
 * id must ask `ReferenceStore` to resolve it — for a Cook/KitchenManager (no
 * `Inventory.Products.View`/`Warehouses.View`/`Beneficiaries.View`) the whole-list cache behind
 * `products()`/`warehouses()`/`beneficiaries()` is never filled on its own, so a caller that skips
 * this shows raw GUIDs (the exact bug M7's `TransactionsListPage`/M8's reports already avoided by
 * calling `resolveEmployeeNames` directly — this is the same fix generalised to the other three
 * kinds and packaged so every Kitchen page doesn't have to repeat the `effect()` wiring itself).
 *
 * Must be called from an injection context (a component/directive constructor or field
 * initializer), exactly like `toSignal`. `idsSignal` should return the deduplicated ids currently
 * on screen — a `computed` over the page's own rows is the usual shape. */
export function useResolvedNames(idsSignal: Signal<readonly string[]>, kind: ResolvableKind): void {
  const referenceStore = inject(ReferenceStore);
  effect(() => {
    const ids = idsSignal();
    if (ids.length === 0) return;
    switch (kind) {
      case 'product':
        referenceStore.resolveProducts(ids);
        break;
      case 'warehouse':
        referenceStore.resolveWarehouses(ids);
        break;
      case 'beneficiary':
        referenceStore.resolveBeneficiaries(ids);
        break;
      // W0 (web chain, R1): sponsor / donor / payee ids for Kitchen and Finance roles, and employee names.
      case 'supplier':
        referenceStore.resolveSuppliers(ids);
        break;
      case 'employee':
        referenceStore.resolveEmployeeNames(ids);
        break;
    }
  });
}
