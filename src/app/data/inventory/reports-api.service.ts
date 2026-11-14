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
import type {
  AdjustmentReportRow,
  AidValueRow,
  BatchTraceReport,
  BeneficiaryAssistanceRow,
  CurrentStockRow,
  DistributionReportRow,
  ExpiringStockRow,
  LowStockRow,
  ReportPage,
  StockMovementRow,
  SupplierCatalogueRow,
  SupplierHistoryRow,
  TransferReportRow,
} from './models/report.model';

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
    return this.http
      .get<T[]>(url, { params: p, observe: 'response' })
      .pipe(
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

  currentStock(params: Record<string, unknown>) {
    return this.http.get<ReportPage<CurrentStockRow>>('/api/inventory/reports/current-stock', {
      params: cleanParams(params),
    });
  }

  stockMovement(params: Record<string, unknown>) {
    return this.http.get<ReportPage<StockMovementRow>>('/api/inventory/reports/stock-movement', {
      params: cleanParams(params),
    });
  }

  lowStock(params: Record<string, unknown>) {
    return this.http.get<ReportPage<LowStockRow>>('/api/inventory/reports/low-stock', {
      params: cleanParams(params),
    });
  }

  expiringStock(params: Record<string, unknown>) {
    return this.http.get<ReportPage<ExpiringStockRow>>('/api/inventory/reports/expiring-stock', {
      params: cleanParams(params),
    });
  }

  supplierHistory(params: Record<string, unknown>) {
    return this.http.get<ReportPage<SupplierHistoryRow>>(
      '/api/inventory/reports/supplier-history',
      { params: cleanParams(params) },
    );
  }

  distributions(params: Record<string, unknown>) {
    return this.http.get<ReportPage<DistributionReportRow>>(
      '/api/inventory/reports/distributions',
      { params: cleanParams(params) },
    );
  }

  /** `familyId` is required by the server (not nullable on the query). */
  beneficiaryAssistance(params: Record<string, unknown>) {
    return this.http.get<ReportPage<BeneficiaryAssistanceRow>>(
      '/api/inventory/reports/beneficiary-assistance',
      { params: cleanParams(params) },
    );
  }

  aidValue(params: Record<string, unknown>) {
    return this.http.get<ReportPage<AidValueRow>>('/api/inventory/reports/aid-value', {
      params: cleanParams(params),
    });
  }

  adjustments(params: Record<string, unknown>) {
    return this.http.get<ReportPage<AdjustmentReportRow>>('/api/inventory/reports/adjustments', {
      params: cleanParams(params),
    });
  }

  transfers(params: Record<string, unknown>) {
    return this.http.get<ReportPage<TransferReportRow>>('/api/inventory/reports/transfers', {
      params: cleanParams(params),
    });
  }

  /** Not paged, no export flag — a single batch's own full trace, org-wide across every warehouse
   * it ever moved through (deliberately no warehouseId filter). */
  batchTraceability(params: Record<string, unknown>) {
    return this.http.get<BatchTraceReport>('/api/inventory/reports/batch-traceability', {
      params: cleanParams(params),
    });
  }

  supplierCatalogue(params: Record<string, unknown>) {
    return this.http.get<ReportPage<SupplierCatalogueRow>>(
      '/api/inventory/reports/supplier-catalogue',
      { params: cleanParams(params) },
    );
  }
}
