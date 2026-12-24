import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { number } from '@core/format/format';
import type { ResolvableUom } from '@data/inventory/models/item.model';
import { KitchenLookupsApiService } from '@data/kitchen/kitchen-lookups-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import type { EntityPickerOption } from '@ui/entity-picker/entity-picker';
import type { FieldOption } from '@ui/field/field';

export interface StoreProductOption extends EntityPickerOption {
  readonly allowsFractions: boolean;
}

/**
 * W4 (KS-W1): product search for the kitchen-store drawers. An Inventory caller searches the whole product list it
 * already holds (`Inventory.Products.View`); a Kitchen caller (no Products.View) searches `/api/kitchen/lookups/products`
 * — the same split the kitchen material-request drawer uses (M9 F1/R1).
 */
@Injectable({ providedIn: 'root' })
export class StoreProductSearch {
  private readonly permissions = inject(PermissionService);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly lookups = inject(KitchenLookupsApiService);

  async search(text: string): Promise<readonly StoreProductOption[]> {
    const q = text.trim();
    if (this.permissions.has(InventoryPermissions.Products.View)) {
      return [...this.referenceStore.activeItems().values()]
        .filter((p) => !q || p.nameAr.includes(q))
        .slice(0, 50)
        .map((p) => ({ id: p.id, label: p.nameAr, allowsFractions: p.allowsFractions }));
    }
    const rows = await firstValueFrom(this.lookups.searchProducts(q));
    return rows.map((r) => ({ id: r.id, label: r.nameAr, disabled: !r.isActive, allowsFractions: r.allowsFractions }));
  }
}

/** An item's units as a select shows them. */
export function uomOptions(uoms: readonly ResolvableUom[]): readonly FieldOption[] {
  return uoms.map((u) => ({ value: u.uomId, label: u.source === 'Stock' ? `${u.nameAr} (وحدة المخزون)` : `${u.nameAr} (= ${number(u.factor)})` }));
}

/** What an item picker of these windows needs: the answers to the last search. Call it in an injection context. */
export function storeProductPicker() {
  const products = inject(StoreProductSearch);
  const reference = inject(ReferenceStore);
  const options = signal<readonly StoreProductOption[]>([]);
  const searching = signal(false);
  const last = signal<string | null>(null);
  const search = async (text: string): Promise<void> => {
    last.set(text);
    searching.set(true);
    try {
      options.set(await products.search(text));
    } finally {
      searching.set(false);
    }
  };
  // INV3-W5: a search typed while the item list loads answered nothing - it runs again once the list is in.
  effect(() => {
    reference.activeItems();
    const text = untracked(last);
    if (text !== null) untracked(() => void search(text));
  });
  return { options: options.asReadonly(), searching: searching.asReadonly(), search };
}
