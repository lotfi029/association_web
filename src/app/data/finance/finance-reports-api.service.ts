import { HttpClient } from '@angular/common/http';
import { map } from 'rxjs';
import { Injectable, inject } from '@angular/core';
import { XlsxExportInfo, downloadFile, xlsxParams } from '@core/http/download';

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

  /** BS-W5b: the reply and its `X-Total-Count` (the BS-A9 sponsorship reports page server-side; null when absent). */
  getWithTotal<T>(path: string, params: FinanceReportParams) {
    return this.http
      .get<T>(path.startsWith('/') ? path : `/api/finance/reports/${path}`, { params: { ...params }, observe: 'response' })
      .pipe(
        map((res) => {
          const header = res.headers.get('X-Total-Count');
          const total = header === null ? null : Number(header);
          return { data: res.body as T, total: total !== null && Number.isFinite(total) ? total : null };
        }),
      );
  }

  /** Downloads the report as CSV (`?format=csv`). */
  downloadCsv(path: string, params: FinanceReportParams): Promise<void> {
    return downloadFile(this.http, `/api/finance/reports/${path}`, {
      params: { ...params, format: 'csv' },
      fallbackName: `${path}.csv`,
    });
  }

  /** Downloads the report as the styled Excel sheet (`?format=xlsx`, design B) — same gate and query as the CSV. */
  downloadXlsx(path: string, params: FinanceReportParams, info: XlsxExportInfo): Promise<void> {
    return downloadFile(this.http, `/api/finance/reports/${path}`, {
      params: xlsxParams(params, info),
      fallbackName: `${path}.xlsx`,
    });
  }
}
