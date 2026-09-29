import { Injectable, computed, inject } from '@angular/core';
import { ActiveSeasonStore } from '@data/reference/active-season.store';
import { ScopeStore } from '@data/reference/scope.store';

/**
 * W6 (SE-W W1 + FIX-2/FIX-4 delta): may the header kitchen take new season-stamped documents (plans, orders, requests,
 * distributions, waste, write-offs, returns)? Not when it is inactive (its season was closed — the server answers 409
 * `Kitchen.Inactive`) nor when it has no Active season (409 `Season.NoActiveSeason`). «كل المطابخ» or a season state not
 * loaded yet leaves the buttons on — the server still decides.
 */
@Injectable({ providedIn: 'root' })
export class KitchenWriteGate {
  private readonly scopeStore = inject(ScopeStore);
  private readonly seasons = inject(ActiveSeasonStore);

  readonly kitchenInactive = computed(() => {
    const id = this.scopeStore.selectedKitchenId();
    if (!id) return false;
    return this.scopeStore.kitchenScope().kitchens.find((k) => k.id === id)?.isActive === false;
  });

  readonly noActiveSeason = computed(() => this.seasons.selected() === null);

  readonly canCreate = computed(() => !this.kitchenInactive() && !this.noActiveSeason());
}
