import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { downloadFile } from '@core/http/download';
import type {
  MealsBySponsorReportPage,
  ProductionPlanReport,
  ProductionReport,
  ProductionReportCsvSection,
  SeasonReport,
  SeasonSponsorReport,
} from './models/kitchen-season-report.model';

/**
 * W6 (SE-W W4/W5): R1 (production report, per order and per plan, with its per-section CSV), R2 (season sponsor
 * report and one sponsor's letter) under `/api/kitchen/reports` — read verbatim from the API repo's
 * `Kitchen.Infrastructure/Endpoints/KitchenReportEndpoints.cs` — and the «الوجبات حسب الراعي» report
 * (`ProductionRequestEndpoints.cs`). All `Kitchen.Reports.View`; the CSV and `export=true` need `Kitchen.Reports.Export`;
 * `live=true` on a frozen season report is Admin only (`Report.LiveNotPermitted`).
 */
@Injectable({ providedIn: 'root' })
export class KitchenSeasonReportsApiService {
  private readonly http = inject(HttpClient);

  production(orderId: string) {
    return this.http.get<ProductionReport>(`/api/kitchen/reports/production/${orderId}`);
  }

  /** F8: one section as a UTF-8 (BOM) CSV, saved under the server's `{orderNumber}-{section}.csv`. */
  downloadProductionCsv(
    orderId: string,
    section: ProductionReportCsvSection,
    orderNumber: string,
  ): Promise<void> {
    return downloadFile(this.http, `/api/kitchen/reports/production/${orderId}/csv`, {
      params: { section },
      fallbackName: `${orderNumber}-${section}.csv`,
    });
  }

  productionPlan(planId: string) {
    return this.http.get<ProductionPlanReport>(`/api/kitchen/reports/production-plan/${planId}`);
  }

  season(seasonId: string, live = false) {
    const params: Record<string, string> = live ? { live: 'true' } : {};
    return this.http.get<SeasonReport>(`/api/kitchen/reports/season/${seasonId}`, { params });
  }

  seasonSponsor(seasonId: string, supplierId: string, live = false) {
    const params: Record<string, string> = live ? { live: 'true' } : {};
    return this.http.get<SeasonSponsorReport>(
      `/api/kitchen/reports/season/${seasonId}/sponsor/${supplierId}`,
      { params },
    );
  }

  /** The endpoint's own query names are `from` / `to` (not `fromDate` / `toDate`). */
  mealsBySponsor(params: {
    readonly kitchenId?: string;
    readonly from?: string;
    readonly to?: string;
    readonly page?: number;
    readonly pageSize?: number;
    readonly export?: boolean;
  }) {
    const query: Record<string, string | number | boolean> = {};
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '')
        query[key] = value as string | number | boolean;
    }
    return this.http.get<MealsBySponsorReportPage>('/api/kitchen/reports/meals-by-sponsor', {
      params: query,
    });
  }
}
