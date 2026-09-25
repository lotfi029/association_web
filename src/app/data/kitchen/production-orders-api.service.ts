import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { CreateProductionOrderCommand, ProductionOrderDetail, ProductionOrderSummary } from './models/production-order.model';

/** M7. `/api/production-orders` — read verbatim from
 * `Kitchen.Contracts/Production/ProductionOrderContracts.cs` and
 * `Kitchen.Infrastructure/Endpoints/ProductionOrderEndpoints.cs`. No separate `.Update` permission
 * (N8's own asymmetry) — line-quantity management is gated on `.Create`. */
@Injectable({ providedIn: 'root' })
export class ProductionOrdersApiService {
  private readonly http = inject(HttpClient);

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
}
