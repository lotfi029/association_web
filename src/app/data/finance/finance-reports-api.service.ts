import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { downloadFile } from '@core/http/download';

/** A report's query string (empty values are dropped by the caller). */
export type FinanceReportParams = Readonly<Record<string, string | number>>;

/**
 * W11. `/api/finance/reports/*` — `Finance.Infrastructure/Endpoints/FinanceReportEndpoints.cs`. JSON under
 * `Finance.Reports.View`; `?format=csv` under `Finance.Reports.Export` — the caller hides the button without it (never a
 * 403). The CSV is a UTF-8-with-BOM file fetched as a blob and saved under the server's `Content-Disposition` name.
 */
@Injectable({ providedIn: 'root' })
export class FinanceReportsApiService {
  private readonly http = inject(HttpClient);

  /** `path` is the report's route segment (`fund-statement`, `register`, …). */
  get<T>(path: string, params: FinanceReportParams) {
    return this.http.get<T>(path.startsWith('/') ? path : `/api/finance/reports/${path}`, { params: { ...params } });
  }

  /** Downloads the report as CSV (`?format=csv`). */
  downloadCsv(path: string, params: FinanceReportParams): Promise<void> {
    return downloadFile(this.http, `/api/finance/reports/${path}`, {
      params: { ...params, format: 'csv' },
      fallbackName: `${path}.csv`,
    });
  }
}
