import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { ScopeStore } from './scope.store';

/** The one wire field the header needs from `SeasonSummary` (`Kitchen.Contracts/Seasons/SeasonContracts.cs`). */
export interface ActiveSeasonRef {
  readonly id: string;
  readonly nameAr: string;
  readonly kitchenId: string;
  readonly endDate: string;
}

/**
 * W6 (SE-W W1): the header kitchen's Active season, next to the kitchen selector, and the kitchen pages' «لا يوجد موسم
 * نشط» banner. It lives in `data/reference` because the shell (layout) may only reach this folder. One
 * `GET /api/kitchen/seasons?status=Active` per load (`Kitchen.Seasons.View`; never attempted without it), keyed by kitchen;
 * `reload()` after an activate / close.
 */
@Injectable({ providedIn: 'root' })
export class ActiveSeasonStore {
  private readonly http = inject(HttpClient);
  private readonly permissions = inject(PermissionService);
  private readonly scopeStore = inject(ScopeStore);

  private readonly _active = signal<ReadonlyMap<string, ActiveSeasonRef> | null>(null);
  private loading: Promise<void> | null = null;

  readonly canRead = computed(() => this.permissions.has(KitchenPermissions.Seasons.View));

  /** The selected kitchen's Active season; `undefined` = not known yet (or the caller can't read seasons, or «all»). */
  readonly selected = computed<ActiveSeasonRef | null | undefined>(() => {
    const kitchenId = this.scopeStore.selectedKitchenId();
    if (!kitchenId || !this.canRead()) return undefined;
    const map = this._active();
    if (!map) {
      void this.load();
      return undefined;
    }
    return map.get(kitchenId) ?? null;
  });

  /** The Active season of `kitchenId` (null = none, undefined = not loaded). */
  of(kitchenId: string | null): ActiveSeasonRef | null | undefined {
    if (!kitchenId || !this.canRead()) return undefined;
    const map = this._active();
    if (!map) {
      void this.load();
      return undefined;
    }
    return map.get(kitchenId) ?? null;
  }

  reload(): void {
    this.loading = null;
    void this.load(true);
  }

  reset(): void {
    this._active.set(null);
    this.loading = null;
  }

  private load(force = false): Promise<void> {
    if (this.loading && !force) return this.loading;
    if (!this.canRead()) return Promise.resolve();
    this.loading = firstValueFrom(this.http.get<readonly ActiveSeasonRef[]>('/api/kitchen/seasons', { params: { status: 'Active' } }))
      .then((rows) => this._active.set(new Map(rows.map((r) => [r.kitchenId, r]))))
      .catch(() => this._active.set(new Map()));
    return this.loading;
  }
}
