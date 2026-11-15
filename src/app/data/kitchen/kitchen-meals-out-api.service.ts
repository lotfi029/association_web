import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { query, type Created } from './kitchen-http';
import type {
  CreateMealDistributionCommand,
  CreateMealWasteCommand,
  DeliverRequest,
  MealBatchSummary,
  MealDistributionSummary,
  MealWasteSummary,
} from './models/kv2.model';

/** KW6: `MealOutEndpoints.cs` — meal batches, distributions (Draft → Approved → Dispatched → Delivered, or Cancelled), the
 * delivery proof (MD-8) and meal waste. */
@Injectable({ providedIn: 'root' })
export class KitchenMealsOutApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/kitchen';

  batches(
    filters: {
      readonly kitchenId?: string | null;
      readonly mealId?: string | null;
      readonly lineId?: string | null;
      readonly status?: string | null;
      readonly expiringWithinHours?: number | null;
    } = {},
  ) {
    return this.http.get<readonly MealBatchSummary[]>(`${this.base}/meal-batches`, { params: query(filters) });
  }
  batch(id: string) {
    return this.http.get<MealBatchSummary>(`${this.base}/meal-batches/${id}`);
  }

  distributions(filters: { readonly kitchenId?: string | null; readonly status?: string | null; readonly mode?: string | null } = {}) {
    return this.http.get<readonly MealDistributionSummary[]>(`${this.base}/meal-distributions`, { params: query(filters) });
  }
  distribution(id: string) {
    return this.http.get<MealDistributionSummary>(`${this.base}/meal-distributions/${id}`);
  }
  createDistribution(command: CreateMealDistributionCommand) {
    return this.http.post<Created>(`${this.base}/meal-distributions`, command);
  }
  approve(id: string) {
    return this.http.post<void>(`${this.base}/meal-distributions/${id}/approve`, {});
  }
  /** Batches are allocated FEFO here, all or nothing. */
  dispatch(id: string) {
    return this.http.post<void>(`${this.base}/meal-distributions/${id}/dispatch`, {});
  }
  /** Each line once; a shortfall needs a reason. */
  deliver(id: string, request: DeliverRequest) {
    return this.http.post<void>(`${this.base}/meal-distributions/${id}/deliver`, request);
  }
  cancel(id: string, reason: string | null) {
    return this.http.post<void>(`${this.base}/meal-distributions/${id}/cancel`, { reason });
  }
  /** MD-8: Dispatched or Delivered only; .jpg/.jpeg/.png/.pdf ≤ 10 MB. */
  uploadProof(id: string, file: File) {
    const form = new FormData();
    form.append('file', file, file.name);
    return this.http.put<void>(`${this.base}/meal-distributions/${id}/proof`, form);
  }
  proof(id: string) {
    return this.http.get(`${this.base}/meal-distributions/${id}/proof`, { responseType: 'blob' });
  }

  waste(filters: { readonly kitchenId?: string | null; readonly mealBatchId?: string | null } = {}) {
    return this.http.get<readonly MealWasteSummary[]>(`${this.base}/meal-waste`, { params: query(filters) });
  }
  createWaste(command: CreateMealWasteCommand) {
    return this.http.post<Created>(`${this.base}/meal-waste`, command);
  }
}
