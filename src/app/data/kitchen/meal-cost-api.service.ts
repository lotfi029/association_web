import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { MealCost, SetBatchMoneyRequest } from './models/meal-cost.model';

/** W7: `Kitchen.Infrastructure/Endpoints/MealCostEndpoints.cs`. */
@Injectable({ providedIn: 'root' })
export class MealCostApiService {
  private readonly http = inject(HttpClient);

  /** `Kitchen.Costing.View` + kitchen scope. */
  get(orderId: string) {
    return this.http.get<MealCost>(`/api/production-orders/${orderId}/meal-cost`);
  }

  /** `Kitchen.Costing.Manage` + writable kitchen. Returns the recomputed cost. Codes: `Costing.OrderCancelled`,
   * `Costing.SeasonClosed`, `Costing.NoServings`, `Kitchen.Inactive`. */
  setBatchMoney(orderId: string, request: SetBatchMoneyRequest) {
    return this.http.put<MealCost>(`/api/production-orders/${orderId}/batch-money`, request);
  }
}
