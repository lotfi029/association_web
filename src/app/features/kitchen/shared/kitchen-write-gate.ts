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

  /**
   * KXW-2 (review K1): the same rule for ONE kitchen — the document's own, not the header's. A drawer opened from «كل
   * المطابخ» or from another kitchen's list asks about its order's / plan's kitchen. Unknown (the kitchen is not in the
   * caller's scope list, or seasons are not loaded / not readable) leaves the button on — the server still decides.
   * Reactive when called inside a template or a `computed` (it reads the scope and the season signals).
   */
  canCreateFor(kitchenId: string | null | undefined): boolean {
    if (!kitchenId) return true;
    if (this.scopeStore.kitchenScope().kitchens.find((k) => k.id === kitchenId)?.isActive === false) return false;
    return this.seasons.of(kitchenId) !== null;
  }
}
