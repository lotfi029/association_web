import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { pageThrough } from '@util/page-through';
import type { StockListPage } from './models/stock.model';

/** M5. `/api/inventory/stock` — `Inventory.Stock.View`. */
@Injectable({ providedIn: 'root' })
export class StockApiService {
  private readonly http = inject(HttpClient);

  list(
    filters: {
      readonly warehouseId?: string;
      readonly supplierId?: string;
      readonly page?: number;
      readonly pageSize?: number;
    } = {},
  ) {
    const params: Record<string, string> = {};
    if (filters.warehouseId) params['warehouseId'] = filters.warehouseId;
    if (filters.supplierId) params['supplierId'] = filters.supplierId;
    params['page'] = String(filters.page ?? 0);
    params['pageSize'] = String(filters.pageSize ?? 20);
    return this.http.get<StockListPage>('/api/inventory/stock', { params });
  }

  /** CR-WEB (WEBF-2/3): every stock row of `warehouseId` — 0-based pages of 200 (the API cap) until `totalCount`. A
   * screen that counts, issues or compares a store's whole balance must use this, never one page. */
  listAll(warehouseId: string): Promise<StockListPage> {
    return pageThrough(
      (page, pageSize) => firstValueFrom(this.list({ warehouseId, page, pageSize })),
      { firstPage: 0 },
    );
  }
}
