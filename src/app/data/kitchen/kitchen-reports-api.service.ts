import { HttpClient, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { query } from './kitchen-http';
import type { KitchenDashboard, ProductionPeriodReport, SponsorKitchenSummary } from './models/kv2.model';

/** The common filter of every row report (`/api/kitchen/reports/*`). Paged with `page` + `pageSize` (0-based, X-Total-Count). */
export interface KitchenReportFilter {
  readonly fundId?: string | null;
  readonly warehouseId?: string | null;
  readonly mealId?: string | null;
  readonly from?: string | null;
  readonly to?: string | null;
  readonly page?: number | null;
  readonly pageSize?: number | null;
}

/** KW7: `ReportEndpoints.cs` — the dashboard (`Kitchen.Dashboard.View`), the production report and the row reports
 * (`Kitchen.Reports.View`), and the sponsor's kitchen summary (AF-K1). No CSV in V2 (D-19). Money is null without
 * `Kitchen.Costing.View`. */
@Injectable({ providedIn: 'root' })
export class KitchenReportsApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/kitchen/reports';

  dashboard(warehouseId: string | null = null) {
    return this.http.get<KitchenDashboard>(`${this.base}/dashboard`, { params: query({ warehouseId }) });
  }
  /** The production report for a date range (replaces the season report), narrowed by fund, warehouse and sponsor. */
  production(from: string, to: string, fundId: string | null = null, warehouseId: string | null = null, sponsorSupplierId: string | null = null) {
    return this.http.get<ProductionPeriodReport>(`${this.base}/production`, { params: query({ from, to, fundId, warehouseId, sponsorSupplierId }) });
  }
  /** `Production.View` OR `MealDistributions.View`. */
  sponsor(supplierId: string) {
    return this.http.get<SponsorKitchenSummary>(`${this.base}/sponsors/${supplierId}`);
  }
  /** A row report by its route name (`production-cost`, `distribution`, …), with the total from X-Total-Count. */
  rows<T>(name: string, filter: KitchenReportFilter & Readonly<Record<string, string | number | boolean | null | undefined>>) {
    return this.http.get<T>(`${this.base}/${name}`, { params: query(filter), observe: 'response' });
  }
  /** FIX-K4: a row report's server CSV (`?format=csv`, every row, `Kitchen.Reports.Export` — 403 without it). */
  csv(name: string, filter: Readonly<Record<string, string | number | boolean | null | undefined>>) {
    return this.http.get(`${this.base}/${name}`, { params: query({ ...filter, page: null, pageSize: null, format: 'csv' }), responseType: 'blob', observe: 'response' });
  }
  /** «خطاب الكافل» — one sponsor's letter for a date range, `pdf` or `docx` (`Kitchen.Reports.View`). */
  sponsorLetter(supplierId: string, from: string, to: string, format: 'pdf' | 'docx') {
    return this.http.get(`${this.base}/sponsors/${supplierId}/letter`, { params: { from, to, format }, responseType: 'blob', observe: 'response' });
  }
  static total(response: HttpResponse<unknown>): number | null {
    const raw = response.headers.get('X-Total-Count');
    return raw === null ? null : Number(raw);
  }
}
