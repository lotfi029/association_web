import { HttpClient, HttpResponse } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { totalCount } from '@util/server-paging';
import type {
  LendingByDonorRow,
  LendingSummary,
  LendingUtilisationRow,
  RetirementSummary,
} from './models/lending.model';
import { Injectable, inject } from '@angular/core';
import { XlsxExportInfo, xlsxParams } from '@core/http/download';
import type { ReportPage } from './models/report.model';
import type {
  IssuesByFamilyRow,
  LowStockRow,
  ReceiptsBySupplierRow,
  StockBalanceReport,
  StockLedgerReport,
} from './models/stock-report.model';

/** Params common to every paged report. Typed as `Record<string, unknown>` — the caller
 * (`report-registry.ts`'s own `ReportDef.fetch`) builds this generically across 13 differently-
 * shaped reports and can't statically narrow each value's type any further; this function is the
 * actual boundary that enforces the real HTTP-param shape (string/number/boolean only), at runtime,
 * right before the request goes out. `undefined`/`''` values are dropped. */
function cleanParams(params: Record<string, unknown>): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(params)) {
    if (
      value !== undefined &&
      value !== '' &&
      (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
    ) {
      out[key] = value;
    }
  }
  return out;
}

/** The params without the named keys (the lending reads take no `export`, and RP4/RP6 no paging). */
function without(
  params: Record<string, unknown>,
  ...keys: readonly string[]
): Record<string, unknown> {
  return Object.fromEntries(Object.entries(params).filter(([k]) => !keys.includes(k)));
}

/** INV3: the V3 reports take no `export` flag and cap a page at 500 (`OptionalPaging.MaxPageSize`). */
function v3(params: Record<string, unknown>): Record<string, unknown> {
  const p = without(params, 'export');
  if (typeof p['pageSize'] === 'number' && p['pageSize'] > 500) p['pageSize'] = 500;
  return p;
}

/** M8. `/api/inventory/reports/*` — read verbatim from
 * `Inventory.Contracts/Reports/ReportContracts.cs` and
 * `Inventory.Infrastructure/Endpoints/ReportEndpoints.cs`. FR-RPT-001..013. */
@Injectable({ providedIn: 'root' })
export class InventoryReportsApiService {
  private readonly http = inject(HttpClient);

  /** LR (RP2/RP5/RP7): the lending lists page with `X-Total-Count` and a body array, at most 200 a page - the CSV export
   * loop's 5000 is clamped here, so it simply takes more pages. `export` is the reports' own flag, not these lists'. */
  private lendingPage<T>(url: string, params: Record<string, unknown>): Observable<ReportPage<T>> {
    const p = cleanParams(without(params, 'export'));
    if (typeof p['pageSize'] === 'number' && p['pageSize'] > 200) p['pageSize'] = 200;
    return this.http.get<T[]>(url, { params: p, observe: 'response' }).pipe(
      map((res: HttpResponse<T[]>) => ({
        items: res.body ?? [],
        totalCount: totalCount(res.headers, (res.body ?? []).length),
      })),
    );
  }

  lendingsReport(params: Record<string, unknown>): Observable<ReportPage<LendingSummary>> {
    return this.lendingPage('/api/inventory/lendings', params);
  }

  retirementsReport(params: Record<string, unknown>): Observable<ReportPage<RetirementSummary>> {
    return this.lendingPage('/api/inventory/retirement-requests', params);
  }

  /** RP4 / RP6: whole lists (one row per product / donor), not paged. */
  lendingUtilisation(
    params: Record<string, unknown>,
  ): Observable<ReportPage<LendingUtilisationRow>> {
    return this.http
      .get<LendingUtilisationRow[]>('/api/inventory/lendings/reports/utilisation', {
        params: cleanParams(without(params, 'page', 'pageSize', 'export')),
      })
      .pipe(map((items) => ({ items, totalCount: items.length })));
  }

  lendingByDonor(params: Record<string, unknown>): Observable<ReportPage<LendingByDonorRow>> {
    return this.http
      .get<LendingByDonorRow[]>('/api/inventory/lendings/reports/by-donor', {
        params: cleanParams(without(params, 'page', 'pageSize', 'export')),
      })
      .pipe(map((items) => ({ items, totalCount: items.length })));
  }

  // ─── INV3-W5: the five V3 stock reports (0-based, ≤ 500 a page; the totals in `meta` feed the metric tiles) ───
  stockLedger(params: Record<string, unknown>): Observable<ReportPage<unknown>> {
    return this.http
      .get<StockLedgerReport>('/api/inventory/reports/stock-ledger', {
        params: cleanParams(v3(params)),
      })
      .pipe(
        map((r) => ({
          items: r.rows,
          totalCount: r.totalCount,
          meta: { openingQty: r.openingQty, openingValue: r.openingValue },
        })),
      );
  }

  stockBalance(params: Record<string, unknown>): Observable<ReportPage<unknown>> {
    return this.http
      .get<StockBalanceReport>('/api/inventory/reports/stock-balance', {
        params: cleanParams(v3(params)),
      })
      .pipe(
        map((r) => ({
          items: r.rows,
          totalCount: r.totalCount,
          meta: { totalValue: r.totalValue },
        })),
      );
  }

  lowStock(params: Record<string, unknown>): Observable<ReportPage<LowStockRow>> {
    return this.v3Page('/api/inventory/reports/low-stock', params);
  }

  issuesByFamily(params: Record<string, unknown>): Observable<ReportPage<IssuesByFamilyRow>> {
    return this.v3Page('/api/inventory/reports/issues-by-family', params);
  }

  receiptsBySupplier(
    params: Record<string, unknown>,
  ): Observable<ReportPage<ReceiptsBySupplierRow>> {
    return this.v3Page('/api/inventory/reports/receipts-by-supplier', params);
  }

  /** A V3 report's whole result as the server's CSV (`Inventory.Reports.Export`, checked before the query). */
  csv(report: string, params: Record<string, unknown>): Observable<Blob> {
    const p = cleanParams(without(v3(params), 'page', 'pageSize'));
    return this.http.get(`/api/inventory/reports/${report}`, {
      params: { ...p, format: 'csv' },
      responseType: 'blob',
    });
  }

  /** The same report as the styled Excel sheet (`?format=xlsx`, design B): the response, so the caller keeps the server's
   * file name. */
  xlsx(report: string, params: Record<string, unknown>, info: XlsxExportInfo): Observable<HttpResponse<Blob>> {
    const p = cleanParams(without(v3(params), 'page', 'pageSize'));
    return this.http.get(`/api/inventory/reports/${report}`, {
      params: xlsxParams(p, info),
      observe: 'response',
      responseType: 'blob',
    });
  }

  private v3Page<T>(url: string, params: Record<string, unknown>): Observable<ReportPage<T>> {
    return this.http
      .get<T[]>(url, { params: cleanParams(v3(params)), observe: 'response' })
      .pipe(
        map((res: HttpResponse<T[]>) => ({
          items: res.body ?? [],
          totalCount: totalCount(res.headers, (res.body ?? []).length),
        })),
      );
  }
}
