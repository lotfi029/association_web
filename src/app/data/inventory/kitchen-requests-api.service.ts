import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  OpenKitchenRequestItem,
  OpenKitchenRequestPage,
} from './models/kitchen-request.model';

/** M5. `/api/inventory/kitchen-requests` — `Inventory.StockEntries.View` or `Kitchen.Store.View` (INV2-S6; was `Inventory.KitchenIssues.View`). Read-only. */
@Injectable({ providedIn: 'root' })
export class KitchenRequestsApiService {
  private readonly http = inject(HttpClient);

  list(
    filters: {
      readonly kitchenId?: string;
      readonly page?: number;
      readonly pageSize?: number;
    } = {},
  ) {
    const params: Record<string, string> = {};
    if (filters.kitchenId) params['kitchenId'] = filters.kitchenId;
    params['page'] = String(filters.page ?? 0);
    params['pageSize'] = String(filters.pageSize ?? 20);
    return this.http.get<OpenKitchenRequestPage>('/api/inventory/kitchen-requests', { params });
  }

  /** INV2 (KXF-6 P7): one request in the list's shape — any status except Draft (Draft/unknown → 404). Gated like the
   * list (`Inventory.StockEntries.View` or `Kitchen.Store.View` since INV2-S6). */
  get(id: string) {
    return this.http.get<OpenKitchenRequestItem>(`/api/inventory/kitchen-requests/${id}`);
  }
}
