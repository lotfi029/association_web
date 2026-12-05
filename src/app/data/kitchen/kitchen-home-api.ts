import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { query } from './kitchen-http';
import type { KitchenDecisions, KitchenHome } from './models/kv2.model';

/**
 * KH: the kitchen home's two reads (API `## KH`). Both are `Kitchen.Dashboard.View` OR `Kitchen.Production.View`; money
 * is null without `Kitchen.Costing.View`, the fund null with no warehouse named. No warehouse = everything.
 */
@Injectable({ providedIn: 'root' })
export class KitchenHomeApiService {
  private readonly http = inject(HttpClient);

  /** `date` is ISO (yyyy-MM-dd); a future date answers today. */
  home(warehouseId: string | null, date: string | null) {
    return this.http.get<KitchenHome>('/api/kitchen/home', { params: query({ warehouseId, date }) });
  }

  /** What needs the caller's decision: at most 20 rows, most severe first; `total` counts every row. */
  decisions(warehouseId: string | null) {
    return this.http.get<KitchenDecisions>('/api/kitchen/decisions', { params: query({ warehouseId }) });
  }
}
