import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';

export interface BeneficiaryLookupItem {
  readonly id: string;
  readonly number: string;
  readonly fullNameAr: string;
  readonly isActive: boolean;
}

/** M7. `/api/kitchen/lookups` (singular "kitchen", deliberately distinct from `/api/kitchens`) —
 * cross-module reference reads a Cook-only user can still make, re-exposed through Kitchen's own
 * DTOs. Only `beneficiaries` is used so far, by the meal-distribution Beneficiaries-mode picker;
 * search falls back to active beneficiaries only, matching the same convention as every other
 * `ams-entity-picker` search source in this app. */
@Injectable({ providedIn: 'root' })
export class KitchenLookupsApiService {
  private readonly http = inject(HttpClient);

  /** `Kitchen.MealDistributions.View`. */
  searchBeneficiaries(search: string) {
    return this.http.get<readonly BeneficiaryLookupItem[]>('/api/kitchen/lookups/beneficiaries', { params: { search } });
  }
}
