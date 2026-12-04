import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';

export interface BeneficiaryLookupItem {
  readonly id: string;
  readonly number: string;
  readonly fullNameAr: string;
  readonly isActive: boolean;
  /** FC A1: the family is «موقوفة» - still allowed; the picker warns. */
  readonly isSuspended?: boolean;
}

/** `GET /api/kitchen/lookups/products` (M7 server-side, B1) — `ProductLookupItem`'s own shape,
 * read verbatim from `Kitchen.Contracts.Lookups.KitchenLookupContracts.cs`. */
export interface ProductLookupItem {
  readonly id: string;
  readonly sku: string;
  readonly nameAr: string;
  readonly unitNameAr: string;
  readonly allowsFractions: boolean;
  readonly isActive: boolean;
  /** KW (API follow-up): the stock unit and the template flag. */
  readonly stockUomId: string | null;
  readonly isTemplate: boolean;
}

/** `GET /api/kitchen/lookups/funds` (PNK) — active funds, names only, for a production line's fund. */
export interface KitchenFundLookupItem {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly isActive: boolean;
}

/** `GET /api/kitchen/lookups/warehouses` (PNK) — a warehouse with its own fund. */
export interface KitchenWarehouseLookupItem {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly isActive: boolean;
  readonly fundId: string | null;
}

/** M7/M9. `/api/kitchen/lookups` (singular "kitchen", deliberately distinct from `/api/kitchens`) —
 * cross-module reference reads a Cook-only or KitchenManager-only user (no `Inventory.Products.View`)
 * can still make, re-exposed through Kitchen's own DTOs; search falls back to active items only,
 * matching the same convention as every other `ams-entity-picker` search source in this app. */
@Injectable({ providedIn: 'root' })
export class KitchenLookupsApiService {
  private readonly http = inject(HttpClient);

  /** `Kitchen.MealDistributions.View`. */
  searchBeneficiaries(search: string) {
    return this.http.get<readonly BeneficiaryLookupItem[]>('/api/kitchen/lookups/beneficiaries', { params: { search } });
  }

  /** `Kitchen.Kitchens.View` (the API's gate) — the read side has no dedicated permission of its
   * own, matching `searchBeneficiaries`'s identical shape. */
  searchProducts(search: string) {
    return this.http.get<readonly ProductLookupItem[]>('/api/kitchen/lookups/products', { params: { search } });
  }

  /** Production / Meals / Stock / Settings View. */
  funds() {
    return this.http.get<readonly KitchenFundLookupItem[]>('/api/kitchen/lookups/funds');
  }

  /** Production / Meals / Stock / Settings View; `kind` = Main | Kitchen | All. */
  warehouses(kind: 'Main' | 'Kitchen' | 'All' = 'Main') {
    return this.http.get<readonly KitchenWarehouseLookupItem[]>('/api/kitchen/lookups/warehouses', { params: { kind } });
  }
}
