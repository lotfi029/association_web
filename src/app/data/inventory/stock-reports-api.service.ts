import { HttpClient, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { totalCount } from '@util/server-paging';
import type { LowStockRow, StockBalanceQuery, StockBalanceReport } from './models/stock-report.model';
import { toParams } from './query-params';

export interface ReportRows<T> {
  readonly items: readonly T[];
  readonly totalCount: number;
}

/** INV3-W1. The balances and the low stock (`/api/inventory/reports/*`) as the windows of items and requests ask for them, paged
 * 0-based. The reports page has its own client (`reports-api.service.ts`). */
@Injectable({ providedIn: 'root' })
export class StockReportsApiService {
  private readonly http = inject(HttpClient);

  balance(query: StockBalanceQuery) {
    return this.http.get<StockBalanceReport>('/api/inventory/reports/stock-balance', {
      params: toParams(query),
    });
  }

  lowStock(query: {
    readonly warehouseId?: string;
    /** Only these items (≤ 200; a template's id takes in its variants). */
    readonly itemIds?: readonly string[];
    readonly page?: number;
    readonly pageSize?: number;
  }) {
    return this.rows<LowStockRow>('/api/inventory/reports/low-stock', query);
  }

  private rows<T>(url: string, query: object): Observable<ReportRows<T>> {
    return this.http
      .get<T[]>(url, { params: toParams(query), observe: 'response' })
      .pipe(
        map((res: HttpResponse<T[]>) => ({
          items: res.body ?? [],
          totalCount: totalCount(res.headers, (res.body ?? []).length),
        })),
      );
  }
}
