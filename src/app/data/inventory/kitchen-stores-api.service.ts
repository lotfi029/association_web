import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { KitchenStoreOverview } from './models/kitchen-store.model';

/**
 * W4 (KS-W1). `GET /api/inventory/kitchen-stores/overview` — `Inventory.Stock.View` OR `Kitchen.Store.View`,
 * scope-filtered by the server (`Inventory.Infrastructure/Endpoints/KitchenStoreEndpoints.cs`). The one dashboard
 * shown in both modules (Inventory «مخازن المطابخ», Kitchen «مخزن المطبخ»).
 */
@Injectable({ providedIn: 'root' })
export class KitchenStoresApiService {
  private readonly http = inject(HttpClient);

  overview(kitchenId?: string | null) {
    return this.http.get<KitchenStoreOverview>(
      '/api/inventory/kitchen-stores/overview',
      kitchenId ? { params: { kitchenId } } : {},
    );
  }
}
