import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { BatchListPage } from './models/batch.model';

/**
 * M4. `/api/inventory/batches` — `Inventory.Batches.View`. Read verbatim from
 * `Inventory.Contracts/Stock/StockContracts.cs` and
 * `Inventory.Infrastructure/Endpoints/StockEndpoints.cs`. No `productId` filter server-side —
 * callers filter the (small, warehouse-scoped) page client-side.
 */
@Injectable({ providedIn: 'root' })
export class BatchesApiService {
  private readonly http = inject(HttpClient);

  list(filters: { readonly warehouseId?: string; readonly supplierId?: string; readonly page?: number; readonly pageSize?: number } = {}) {
    const params: Record<string, string> = {};
    if (filters.warehouseId) params['warehouseId'] = filters.warehouseId;
    if (filters.supplierId) params['supplierId'] = filters.supplierId;
    params['page'] = String(filters.page ?? 0);
    params['pageSize'] = String(filters.pageSize ?? 200);
    return this.http.get<BatchListPage>('/api/inventory/batches', { params });
  }
}
