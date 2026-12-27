import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { CreateFundCommand, FundAccessItem, FundDocumentFilters, FundModule, FundSummary, UpdateFundRequest } from './models/fund.model';

/**
 * W8. `/api/finance/funds` — `Finance.Infrastructure/Endpoints/FundAccountCategoryEndpoints.cs` (`MapFunds`). Reads
 * `Finance.Funds.View`, writes `…Manage`, the access list `…AssignAccess`. The general fund never stops (409).
 */
@Injectable({ providedIn: 'root' })
export class FundsApiService {
  private readonly http = inject(HttpClient);

  /** The query string of `GET /funds/{id}/documents` (`Finance.Transactions.View`; its first page is 0). */
  static documentParams(filters: FundDocumentFilters): HttpParams {
    let params = new HttpParams().set('page', filters.page - 1).set('size', filters.size);
    for (const key of ['from', 'to', 'search'] as const) if (filters[key].trim()) params = params.set(key, filters[key].trim());
    return params;
  }

  list(includeInactive = false) {
    return this.http.get<readonly FundSummary[]>('/api/finance/funds', { params: { includeInactive } });
  }

  get(id: string) {
    return this.http.get<FundSummary>(`/api/finance/funds/${id}`);
  }

  create(command: CreateFundCommand) {
    return this.http.post<{ id: string }>('/api/finance/funds', command);
  }

  update(id: string, request: UpdateFundRequest) {
    return this.http.put<void>(`/api/finance/funds/${id}`, request);
  }

  /** `confirmWaiting`: the caller was told that documents wait on the fund, and stops it all the same. */
  setActive(id: string, isActive: boolean, confirmWaiting = false) {
    return this.http.post<void>(`/api/finance/funds/${id}/status`, confirmWaiting ? { isActive, confirmWaiting } : { isActive });
  }

  /** `Finance.Funds.AllowNegative` (Admin only). */
  setAllowNegative(id: string, allowNegative: boolean) {
    return this.http.put<void>(`/api/finance/funds/${id}/allow-negative`, { allowNegative });
  }

  /** `…Manage`. A module another active fund serves → 409 `Finance.FundModuleTaken`. */
  setModule(id: string, module: FundModule | null) {
    return this.http.put<void>(`/api/finance/funds/${id}/module`, { module });
  }

  access(id: string) {
    return this.http.get<readonly FundAccessItem[]>(`/api/finance/funds/${id}/access`);
  }

  /** Replaces the whole access list with `employeeIds` (D-FIN-19). */
  setAccess(id: string, employeeIds: readonly string[]) {
    return this.http.put<void>(`/api/finance/funds/${id}/access`, { employeeIds });
  }
}
