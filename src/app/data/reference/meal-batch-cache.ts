import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { ReferenceMealBatch } from './models/reference.model';
import { ReferenceLookupsApiService } from './services/reference-lookups-api.service';

/**
 * W1 (M9.5 G1): a small id → meal batch cache for screens that show a batch they only know by id (the meal-distribution
 * allocation table: `batchNumber` is always null for meal batches, so the batch is shown by its produced date and
 * use-by). Each id is fetched once through `GET /api/meal-batches/{id}` (`Kitchen.Stock.View` — the caller checks it);
 * a failed fetch is remembered as missing so it isn't retried in a loop. `ReferenceStore.invalidateAll()` clears it
 * (sign-out, login, change-password).
 */
@Injectable({ providedIn: 'root' })
export class MealBatchCache {
  private readonly lookups = inject(ReferenceLookupsApiService);
  private readonly _byId = signal<ReadonlyMap<string, ReferenceMealBatch | null>>(new Map());
  private readonly inFlight = new Set<string>();

  readonly byId = this._byId.asReadonly();

  resolve(ids: readonly string[]): void {
    for (const id of new Set(ids)) {
      if (!id || this._byId().has(id) || this.inFlight.has(id)) continue;
      this.inFlight.add(id);
      firstValueFrom(this.lookups.mealBatch(id))
        .then((batch) => this.put(id, batch))
        .catch(() => this.put(id, null))
        .finally(() => this.inFlight.delete(id));
    }
  }

  clear(): void {
    this._byId.set(new Map());
  }

  private put(id: string, batch: ReferenceMealBatch | null): void {
    const next = new Map(this._byId());
    next.set(id, batch);
    this._byId.set(next);
  }
}
