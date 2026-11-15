import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { ReferenceMealBatch } from './models/reference.model';
import { ReferenceLookupsApiService } from './services/reference-lookups-api.service';

/**
 * W1 (M9.5 G1): a small id → meal batch cache for screens that show a batch they only know by id (the meal-distribution
 * allocation table: `batchNumber` is always null for meal batches, so the batch is shown by its produced date and
 * use-by). Each id is fetched once through `GET /api/kitchen/meal-batches/{id}` (`Kitchen.Stock.View` — the caller checks it);
 * a failed fetch is remembered as missing so it isn't retried in a loop. `ReferenceStore.invalidateAll()` clears it
 * (sign-out, login, change-password).
 */
@Injectable({ providedIn: 'root' })
export class MealBatchCache {
  private readonly lookups = inject(ReferenceLookupsApiService);
  private readonly _byId = signal<ReadonlyMap<string, ReferenceMealBatch | null>>(new Map());
  private readonly inFlight = new Set<string>();
  /** WEB-5: bumped by `clear()` — a fetch that started before it never writes into the next session. */
  private generation = 0;

  readonly byId = this._byId.asReadonly();

  resolve(ids: readonly string[]): void {
    for (const id of new Set(ids)) {
      if (!id || this._byId().has(id) || this.inFlight.has(id)) continue;
      this.inFlight.add(id);
      const generation = this.generation;
      const settle = (batch: ReferenceMealBatch | null) => {
        if (generation !== this.generation) return;
        this.inFlight.delete(id);
        this.put(id, batch);
      };
      firstValueFrom(this.lookups.mealBatch(id))
        .then((batch) => settle(batch))
        .catch(() => settle(null));
    }
  }

  clear(): void {
    this.generation++;
    this.inFlight.clear();
    this._byId.set(new Map());
  }

  private put(id: string, batch: ReferenceMealBatch | null): void {
    const next = new Map(this._byId());
    next.set(id, batch);
    this._byId.set(next);
  }
}
