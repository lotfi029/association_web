import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { KitchenDeliveryDetail, KitchenDeliverySummary, ReceiveKitchenDeliveryRequest } from './models/kitchen-delivery.model';

/** M6. `/api/kitchen-deliveries` — read verbatim from
 * `Kitchen.Contracts/Deliveries/KitchenDeliveryContracts.cs`. No create — deliveries are created by
 * Inventory's own confirmed kitchen issue (M5). */
@Injectable({ providedIn: 'root' })
export class KitchenDeliveriesApiService {
  private readonly http = inject(HttpClient);

  /** `Kitchen.Deliveries.View`. */
  list(filters: { readonly kitchenId?: string; readonly status?: string } = {}) {
    const params: Record<string, string> = {};
    if (filters.kitchenId) params['kitchenId'] = filters.kitchenId;
    if (filters.status) params['status'] = filters.status;
    return this.http.get<readonly KitchenDeliverySummary[]>('/api/kitchen-deliveries', { params });
  }

  /** `Kitchen.Deliveries.View`. */
  get(id: string) {
    return this.http.get<KitchenDeliveryDetail>(`/api/kitchen-deliveries/${id}`);
  }

  /** `Kitchen.Deliveries.Receive`. */
  receive(id: string, request: ReceiveKitchenDeliveryRequest) {
    return this.http.put<void>(`/api/kitchen-deliveries/${id}/receive`, request);
  }
}
