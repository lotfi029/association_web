import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { CreateProductionOrderCommand, ProductionOrderDetail, ProductionOrderSummary } from './models/production-order.model';
import type { ReleasePlanResult } from './models/production-plan.model';

/** M7. `/api/production-orders` — read verbatim from
 * `Kitchen.Contracts/Production/ProductionOrderContracts.cs` and
 * `Kitchen.Infrastructure/Endpoints/ProductionOrderEndpoints.cs`. No separate `.Update` permission
 * (N8's own asymmetry) — line-quantity management is gated on `.Create`. */
@Injectable({ providedIn: 'root' })
export class ProductionOrdersApiService {
  private readonly http = inject(HttpClient);

  /** W3 (KW-W W1). `Kitchen.Plans.Approve`. KW-A (K6, R2): exactly one of `materialRequestId` (a Rejected or
   * Cancelled request's MaterialsRejected orders) or `planId` (the plan's MaterialsRejected orders plus its
   * AwaitingMaterials orders with no open request — FIX-6's «دفعة تنتهي قبل تاريخ الخطة» way out). */
  reRequest(by: { readonly materialRequestId: string } | { readonly planId: string }) {
    return this.http.post<ReleasePlanResult>('/api/production-orders/re-request', null, { params: { ...by } });
  }

  /** `Kitchen.Production.View`. */
  list(kitchenId?: string, status?: string) {
    const params: Record<string, string> = {};
    if (kitchenId) params['kitchenId'] = kitchenId;
    if (status) params['status'] = status;
    return this.http.get<readonly ProductionOrderSummary[]>('/api/production-orders', { params });
  }

  /** `Kitchen.Production.View`. */
  get(id: string) {
    return this.http.get<ProductionOrderDetail>(`/api/production-orders/${id}`);
  }

  /** `Kitchen.Production.Create`. Lines are auto-generated server-side from the meal's own recipe. */
  create(command: CreateProductionOrderCommand) {
    return this.http.post<{ id: string }>('/api/production-orders', command);
  }

  /** `Kitchen.Production.Create`. Editable only while Draft. */
  updateLineQuantity(lineId: string, actualQty: number) {
    return this.http.put<void>(`/api/production-orders/lines/${lineId}`, { actualQty });
  }

  /** `Kitchen.Production.Produce`. Draft only; sets `productionDate`, consumes ingredients FEFO,
   * and creates the resulting `MealBatch`. */
  produce(id: string) {
    return this.http.put<void>(`/api/production-orders/${id}/produce`, {});
  }

  /** `Kitchen.Production.Cancel`. Draft only. */
  cancel(id: string) {
    return this.http.put<void>(`/api/production-orders/${id}/cancel`, {});
  }

  /** KS-A2 (P2): an open order's sponsor (null clears it). `Kitchen.Production.Create`. */
  setSponsor(id: string, sponsorSupplierId: string | null) {
    return this.http.put<void>(`/api/production-orders/${id}/sponsor`, { sponsorSupplierId });
  }

  /** KS-A2 (P14): AwaitingPurchase only — request the materials once the purchase is in (409
   * `Production.MaterialsStillMissing` / `Production.NotAwaitingPurchase` otherwise). `Kitchen.Production.Create`. */
  requestMaterials(id: string) {
    return this.http.post<ReleasePlanResult>(`/api/production-orders/${id}/request-materials`, {});
  }
}
