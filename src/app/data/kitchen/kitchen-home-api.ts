import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { query } from './kitchen-http';
import type { KitchenDecisions, KitchenHome } from './models/kv2.model';

/**
 * The kitchen home's two reads (API `## KH`, rebuilt in KL-A4). Both are `Kitchen.Dashboard.View` OR
 * `Kitchen.Production.View`; money is null without `Kitchen.Costing.View`. Every line counts - no warehouse filter.
 */
export type KitchenHomeGroupBy = 'day' | 'week' | 'month' | 'year';

@Injectable({ providedIn: 'root' })
export class KitchenHomeApiService {
  private readonly http = inject(HttpClient);

  /** `from` / `to` are ISO dates (≤ 3 years apart; default the last 30 days); the chart has one bar per `groupBy` unit. */
  home(from: string | null, to: string | null, groupBy: KitchenHomeGroupBy) {
    return this.http.get<KitchenHome>('/api/kitchen/home', { params: query({ from, to, groupBy }) });
  }

  /** What needs the caller's decision: at most 20 rows, most severe first; `total` counts every row. */
  decisions() {
    return this.http.get<KitchenDecisions>('/api/kitchen/decisions');
  }
}
