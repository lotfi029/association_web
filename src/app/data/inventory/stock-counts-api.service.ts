import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CreateStockCountRequest,
  StockCountCreated,
  StockCountDetail,
  StockCountFilters,
  StockCountPage,
  UpdateStockCountRequest,
} from './models/stock-count.model';

const BASE = '/api/inventory/stock-counts';

/** Drops empty values — the API reads an absent parameter as "no filter". */
function params(source: Readonly<Record<string, string | number | boolean | null | undefined>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(source)) if (value !== null && value !== undefined && value !== '') out[key] = String(value);
  return out;
}

/**
 * INV2-S8. `/api/inventory/stock-counts` — read verbatim from `Inventory.Infrastructure/Endpoints/StockCountEndpoints.cs`
 * (plan §2.6). Every route also admits the kitchen-store permission (`Kitchen.Store.View` for reads,
 * `Kitchen.Store.Operate` for writes — the handler narrows it to the kitchen side of a kitchen store). Warehouse scope
 * narrows every read server side.
 */
@Injectable({ providedIn: 'root' })
export class StockCountsApiService {
  private readonly http = inject(HttpClient);

  /** `Inventory.StockCounts.View` or `Kitchen.Store.View`. 1-based `page`, `pageSize` ≤ 200. */
  list(filters: StockCountFilters = {}) {
    return this.http.get<StockCountPage>(BASE, { params: params({ ...filters }) });
  }

  /** `Inventory.StockCounts.View` or `Kitchen.Store.View`. */
  get(id: string) {
    return this.http.get<StockCountDetail>(`${BASE}/${id}`);
  }

  /** `Inventory.StockCounts.Create` or `Kitchen.Store.Operate`. Loads the snapshot. 201. */
  create(request: CreateStockCountRequest) {
    return this.http.post<StockCountCreated>(BASE, request);
  }

  /** `Inventory.StockCounts.Create` or `Kitchen.Store.Operate`. Draft only. 204. */
  update(id: string, request: UpdateStockCountRequest) {
    return this.http.put<void>(`${BASE}/${id}`, request);
  }

  /** `Inventory.StockCounts.Create` or `Kitchen.Store.Operate`. Discards a Draft. 204. */
  delete(id: string) {
    return this.http.delete<void>(`${BASE}/${id}`);
  }

  /** `Inventory.StockCounts.Submit` or `Kitchen.Store.Operate`. Applies the differences (409 when a second confirmer is
   * needed and the caller created it). */
  submit(id: string) {
    return this.http.post<StockCountCreated>(`${BASE}/${id}/submit`, {});
  }

  /** `Inventory.StockCounts.Submit` or `Kitchen.Store.Operate`. A Submitted count; reason required. 204. */
  cancel(id: string, reason: string) {
    return this.http.post<void>(`${BASE}/${id}/cancel`, { reason });
  }
}
