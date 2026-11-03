import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { MealBatchPage, MealBatchSummary } from './models/meal-batch.model';

/** M7. `/api/meal-batches` — read-only, `Kitchen.Stock.View`-gated. `onlyAvailable` defaults to
 * `true` server-side (`RemainingQty > 0 AND UseByUtc > now`); pass `false` for the "include
 * expired/used" toggle. */
@Injectable({ providedIn: 'root' })
export class MealBatchesApiService {
  private readonly http = inject(HttpClient);

  list(kitchenId?: string, mealId?: string, onlyAvailable = true, page = 0, pageSize = 20) {
    const params: Record<string, string | number | boolean> = { onlyAvailable, page, pageSize };
    if (kitchenId) params['kitchenId'] = kitchenId;
    if (mealId) params['mealId'] = mealId;
    return this.http.get<MealBatchPage>('/api/meal-batches', { params });
  }

  get(id: string) {
    return this.http.get<MealBatchSummary>(`/api/meal-batches/${id}`);
  }
}
