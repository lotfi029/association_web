import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { OpenKitchenRequestPage } from './models/kitchen-request.model';

/** M5. `/api/inventory/kitchen-requests` — `Inventory.KitchenIssues.View`. Read-only. */
@Injectable({ providedIn: 'root' })
export class KitchenRequestsApiService {
  private readonly http = inject(HttpClient);

  list(filters: { readonly kitchenId?: string; readonly page?: number; readonly pageSize?: number } = {}) {
    const params: Record<string, string> = {};
    if (filters.kitchenId) params['kitchenId'] = filters.kitchenId;
    params['page'] = String(filters.page ?? 0);
    params['pageSize'] = String(filters.pageSize ?? 50);
    return this.http.get<OpenKitchenRequestPage>('/api/inventory/kitchen-requests', { params });
  }
}
