import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { FinanceDashboard } from './models/finance-dashboard.model';

/** W8. `GET /api/finance/dashboard` (`Finance.Dashboard.View`) — `Finance.Infrastructure/Endpoints/FinanceReportEndpoints.cs`. */
@Injectable({ providedIn: 'root' })
export class FinanceDashboardApiService {
  private readonly http = inject(HttpClient);

  get() {
    return this.http.get<FinanceDashboard>('/api/finance/dashboard');
  }
}
