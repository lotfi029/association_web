import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { KitchenStockItem } from './models/kitchen-stock.model';

/** M6. `/api/kitchen/stock` — `Kitchen.Stock.View`. */
@Injectable({ providedIn: 'root' })
export class KitchenStockApiService {
  private readonly http = inject(HttpClient);

  list(kitchenId?: string) {
    const params: Record<string, string> = {};
    if (kitchenId) params['kitchenId'] = kitchenId;
    return this.http.get<readonly KitchenStockItem[]>('/api/kitchen/stock', { params });
  }
}
