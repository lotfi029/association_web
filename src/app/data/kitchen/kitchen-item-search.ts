import { computed, inject, type Signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { latestSearch, type LatestSearch } from '@util/latest-search';
import { KitchenLookupsApiService, type ProductLookupItem } from './kitchen-lookups-api.service';

export interface KitchenItemSearch extends LatestSearch<ProductLookupItem> {
  /** The items found, as an `ams-entity-picker` shows them. */
  readonly options: Signal<readonly { readonly id: string; readonly label: string }[]>;
}

/** The items a kitchen form may take (active, and no template), searched by name. Call it in an injection context. */
export function kitchenItemSearch(): KitchenItemSearch {
  const lookups = inject(KitchenLookupsApiService);
  const search = latestSearch(async (text) => (await firstValueFrom(lookups.searchProducts(text.trim()))).filter((i) => i.isActive && !i.isTemplate));
  return { ...search, options: computed(() => search.found().map((i) => ({ id: i.id, label: `${i.nameAr} (${i.unitNameAr})` }))) };
}
