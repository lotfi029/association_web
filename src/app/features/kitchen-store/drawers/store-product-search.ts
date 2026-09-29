import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { KitchenLookupsApiService } from '@data/kitchen/kitchen-lookups-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import type { EntityPickerOption } from '@ui/entity-picker/entity-picker';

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
      return [...this.referenceStore.activeProducts().values()]
        .filter((p) => !q || p.nameAr.includes(q))
        .slice(0, 50)
        .map((p) => ({ id: p.id, label: p.nameAr, allowsFractions: p.allowsFractions }));
    }
    const rows = await firstValueFrom(this.lookups.searchProducts(q));
    return rows.map((r) => ({ id: r.id, label: r.nameAr, disabled: !r.isActive, allowsFractions: r.allowsFractions }));
  }
}
