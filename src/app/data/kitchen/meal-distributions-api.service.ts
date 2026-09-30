import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  AddMealDistributionLineRequest,
  CreateMealDistributionCommand,
  MealDistributionAllocationItem,
  MealDistributionDetail,
  MealDistributionSummary,
} from './models/meal-distribution.model';

/** M7. `/api/meal-distributions` — read verbatim from
 * `Kitchen.Contracts/Distributions/MealDistributionContracts.cs` and
 * `Kitchen.Infrastructure/Endpoints/MealDistributionEndpoints.cs`. */
@Injectable({ providedIn: 'root' })
export class MealDistributionsApiService {
  private readonly http = inject(HttpClient);

  /** `Kitchen.MealDistributions.View`. */
  list(kitchenId?: string, status?: string) {
    const params: Record<string, string> = {};
    if (kitchenId) params['kitchenId'] = kitchenId;
    if (status) params['status'] = status;
    return this.http.get<readonly MealDistributionSummary[]>('/api/meal-distributions', { params });
  }

  /** `Kitchen.MealDistributions.View`. */
  get(id: string) {
    return this.http.get<MealDistributionDetail>(`/api/meal-distributions/${id}`);
  }

  /** W1 (G1). `Kitchen.MealDistributions.View`. The FEFO allocation rows of a Confirmed distribution (empty before). */
  allocations(id: string) {
    return this.http.get<readonly MealDistributionAllocationItem[]>(`/api/meal-distributions/${id}/allocations`);
  }

  /** `Kitchen.MealDistributions.Create`. Header only, Draft — lines are added separately. */
  create(command: CreateMealDistributionCommand) {
    return this.http.post<{ id: string }>('/api/meal-distributions', command);
  }

  /** `Kitchen.MealDistributions.Create`. */
  addLine(distributionId: string, request: AddMealDistributionLineRequest) {
    return this.http.post<{ id: string }>(`/api/meal-distributions/${distributionId}/lines`, request);
  }

  /** `Kitchen.MealDistributions.Create`. */
  removeLine(lineId: string) {
    return this.http.delete<void>(`/api/meal-distributions/lines/${lineId}`);
  }

  /** `Kitchen.MealDistributions.Confirm`. FEFO-by-use-by allocation happens here, all-or-nothing. */
  confirm(id: string) {
    return this.http.put<void>(`/api/meal-distributions/${id}/confirm`, {});
  }

  /** `Kitchen.MealDistributions.Cancel`. Draft only. */
  cancel(id: string) {
    return this.http.put<void>(`/api/meal-distributions/${id}/cancel`, {});
  }
}
