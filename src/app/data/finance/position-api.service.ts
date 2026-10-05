import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { downloadFile } from '@core/http/download';
import type { PositionReport } from './models/position.model';
import { queryParams } from './r2-params';

/** R2W1. `GET /api/finance/reports/position?asOf[&format=csv]` — `PositionEndpoints.cs:20` (`Finance.Reports.View`;
 * CSV + `Finance.Reports.Export`). No `fundId` (C4): the rows are the caller's funds plus the total. */
@Injectable({ providedIn: 'root' })
export class PositionApiService {
  private readonly http = inject(HttpClient);

  get(asOf: string | null) {
    return this.http.get<PositionReport>('/api/finance/reports/position', { params: queryParams({ asOf }) });
  }
  exportCsv(asOf: string | null): Promise<void> {
    return downloadFile(this.http, '/api/finance/reports/position', { params: queryParams({ asOf, format: 'csv' }), fallbackName: 'position.csv' });
  }
}
