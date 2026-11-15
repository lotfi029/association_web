import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { query, type Created } from './kitchen-http';
import type {
  CreateMealPlanCommand,
  CreateOperationalPlanCommand,
  MealPlanRow,
  OperationalPlanDetail,
  OperationalPlanSummary,
  PlanHistoryItem,
  ScheduleItem,
  SeasonPlanning,
  SetMealPlanTargetRequest,
  SetMissedReasonRequest,
  UpdateOperationalPlanRequest,
} from './models/kv2.model';

/** KW2: `PlanningEndpoints.cs` — the season's meal plans, operational plans and the schedule (`Kitchen.Plans.*`). Every figure
 * (open, missed, committed) comes from the API's own calculator; the web never recomputes one. */
@Injectable({ providedIn: 'root' })
export class KitchenPlanningApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/kitchen';

  seasonPlanning(seasonId: string) {
    return this.http.get<SeasonPlanning>(`${this.base}/seasons/${seasonId}/planning`);
  }
  schedule(from: string, to: string, filters: { readonly kitchenId?: string | null; readonly seasonId?: string | null } = {}) {
    return this.http.get<readonly ScheduleItem[]>(`${this.base}/schedule`, { params: query({ from, to, ...filters }) });
  }

  createMealPlan(command: CreateMealPlanCommand) {
    return this.http.post<Created>(`${this.base}/meal-plans`, command);
  }
  mealPlan(id: string) {
    return this.http.get<MealPlanRow>(`${this.base}/meal-plans/${id}`);
  }
  mealPlanHistory(id: string) {
    return this.http.get<readonly PlanHistoryItem[]>(`${this.base}/meal-plans/${id}/history`);
  }
  /** `target: null` clears it (the plan follows its operational plans). */
  setMealPlanTarget(id: string, request: SetMealPlanTargetRequest) {
    return this.http.put<void>(`${this.base}/meal-plans/${id}/target`, request);
  }

  operationalPlans(
    filters: {
      readonly kitchenId?: string | null;
      readonly seasonId?: string | null;
      readonly mealId?: string | null;
      readonly status?: string | null;
      readonly from?: string | null;
      readonly to?: string | null;
    } = {},
  ) {
    return this.http.get<readonly OperationalPlanSummary[]>(`${this.base}/operational-plans`, { params: query(filters) });
  }
  operationalPlan(id: string) {
    return this.http.get<OperationalPlanDetail>(`${this.base}/operational-plans/${id}`);
  }
  operationalPlanHistory(id: string) {
    return this.http.get<readonly PlanHistoryItem[]>(`${this.base}/operational-plans/${id}/history`);
  }
  createOperationalPlan(command: CreateOperationalPlanCommand) {
    return this.http.post<Created>(`${this.base}/operational-plans`, command);
  }
  updateOperationalPlan(id: string, request: UpdateOperationalPlanRequest) {
    return this.http.put<void>(`${this.base}/operational-plans/${id}`, request);
  }
  approveOperationalPlan(id: string) {
    return this.http.post<void>(`${this.base}/operational-plans/${id}/approve`, {});
  }
  cancelOperationalPlan(id: string, reason: string) {
    return this.http.post<void>(`${this.base}/operational-plans/${id}/cancel`, { reason });
  }
  setMissedReason(id: string, request: SetMissedReasonRequest) {
    return this.http.put<void>(`${this.base}/operational-plans/${id}/missed-reason`, request);
  }
}
