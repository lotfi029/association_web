import { HttpClient, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { totalCount } from '@util/server-paging';
import type {
  InventoryDashboardV3,
  IssuesByFamilyRow,
  LowStockRow,
  ReceiptsBySupplierRow,
  StockBalanceQuery,
  StockBalanceReport,
  StockLedgerQuery,
  StockLedgerReport,
} from './models/stock-report.model';
import { toParams } from './query-params';

export interface ReportRows<T> {
  readonly items: readonly T[];
  readonly totalCount: number;
}

/** INV3-W1. `/api/inventory/reports/*` (the five V3 reports) and `/api/inventory/dashboard`. JSON is paged 0-based;
 * `csv()` asks the server for the whole report as CSV (`Inventory.Reports.Export`, checked before the query). */
@Injectable({ providedIn: 'root' })
export class StockReportsApiService {
  private readonly http = inject(HttpClient);

  ledger(query: StockLedgerQuery) {
    return this.http.get<StockLedgerReport>('/api/inventory/reports/stock-ledger', {
      params: toParams(query),
    });
  }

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

  issuesByFamily(query: {
    readonly familyId?: string;
    readonly from?: string;
    readonly to?: string;
    readonly page?: number;
    readonly pageSize?: number;
  }) {
    return this.rows<IssuesByFamilyRow>('/api/inventory/reports/issues-by-family', query);
  }

  receiptsBySupplier(query: {
    readonly supplierId?: string;
    readonly kind?: string;
    readonly from?: string;
    readonly to?: string;
    readonly page?: number;
    readonly pageSize?: number;
  }) {
    return this.rows<ReceiptsBySupplierRow>('/api/inventory/reports/receipts-by-supplier', query);
  }

  /** The whole report as the server's CSV (`stock-ledger`, `stock-balance`, `low-stock`, `issues-by-family`,
   * `receipts-by-supplier`). */
  csv(report: string, query: object) {
    return this.http.get(`/api/inventory/reports/${report}`, {
      params: toParams({ ...query, format: 'csv', page: undefined, pageSize: undefined }),
      responseType: 'blob',
    });
  }

  dashboard(warehouseId?: string) {
    return this.http.get<InventoryDashboardV3>('/api/inventory/dashboard', {
      params: toParams({ warehouseId }),
    });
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
