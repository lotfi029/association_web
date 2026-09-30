import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  AddProductionPlanLineRequest,
  ClosePlanResult,
  CreateProductionPlanCommand,
  ProductionPlanDetail,
  ProductionPlanRequirementItem,
  ProductionPlanSummary,
  ReleasePlanResult,
} from './models/production-plan.model';

/** M7. `/api/production-plans` — read verbatim from
 * `Kitchen.Contracts/Planning/ProductionPlanContracts.cs` and
 * `Kitchen.Infrastructure/Endpoints/ProductionPlanEndpoints.cs`. */
@Injectable({ providedIn: 'root' })
export class ProductionPlansApiService {
  private readonly http = inject(HttpClient);

  /** `Kitchen.Plans.View`. */
  list(kitchenId?: string, status?: string) {
    const params: Record<string, string> = {};
    if (kitchenId) params['kitchenId'] = kitchenId;
    if (status) params['status'] = status;
    return this.http.get<readonly ProductionPlanSummary[]>('/api/production-plans', { params });
  }

  /** `Kitchen.Plans.View`. */
  get(id: string) {
    return this.http.get<ProductionPlanDetail>(`/api/production-plans/${id}`);
  }

  /** `Kitchen.Plans.View`. Viewable in any plan status (D-KIT-21). */
  requirements(id: string) {
    return this.http.get<readonly ProductionPlanRequirementItem[]>(`/api/production-plans/${id}/requirements`);
  }

  /** `Kitchen.Plans.Create`. Header only, Draft — lines are added separately. */
  create(command: CreateProductionPlanCommand) {
    return this.http.post<{ id: string }>('/api/production-plans', command);
  }

  /** `Kitchen.Plans.Update`. */
  updateHeader(id: string, planDate: string) {
    return this.http.put<void>(`/api/production-plans/${id}`, { planDate });
  }

  /** `Kitchen.Plans.Update`. Draft only. An inactive meal 409s (`Production.MealInactive`). */
  addLine(planId: string, request: AddProductionPlanLineRequest) {
    return this.http.post<{ id: string }>(`/api/production-plans/${planId}/lines`, request);
  }

  /** `Kitchen.Plans.Update`. */
  removeLine(lineId: string) {
    return this.http.delete<void>(`/api/production-plans/lines/${lineId}`);
  }

  /** `Kitchen.Plans.Approve`. Draft only. */
  approve(id: string) {
    return this.http.put<void>(`/api/production-plans/${id}/approve`, {});
  }

  /** `Kitchen.Plans.Approve`. Approved only — there is no separate Close permission. FIX-1: 200 + `ClosePlanResult`
   * (was 204); offered only when the detail's `canClose`. */
  close(id: string) {
    return this.http.put<ClosePlanResult>(`/api/production-plans/${id}/close`, {});
  }

  /** W3 (KW-W W1). `Kitchen.Plans.Approve`. KW-A (K4): approve a Draft plan if needed, create the orders for lines
   * without a live order, submit the shortfall request (or raise a PO, KS-A2), and move the orders to
   * AwaitingMaterials — or Ready when the kitchen already holds everything. */
  release(id: string) {
    return this.http.post<ReleasePlanResult>(`/api/production-plans/${id}/release`, {});
  }

  /** `Kitchen.Plans.Approve`. Approved only. `409 Plan.ShortageRequestExists` when this plan
   * already has a live generated request. */
  generateShortageRequest(id: string) {
    return this.http.post<{ id: string }>(`/api/production-plans/${id}/generate-request`, {});
  }

  /** `Kitchen.Plans.Approve`. Approved only. `409 Plan.NothingToGenerate` when every line already
   * has a live production order. */
  generateOrders(id: string) {
    return this.http.post<{ orderIds: readonly string[] }>(`/api/production-plans/${id}/generate-orders`, {});
  }
}
