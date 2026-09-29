import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { CreateFundCommand, FundAccessItem, FundSummary, UpdateFundRequest } from './models/fund.model';

/**
 * W8. `/api/finance/funds` — `Finance.Infrastructure/Endpoints/FundAccountCategoryEndpoints.cs` (`MapFunds`). Reads
 * `Finance.Funds.View`, writes `…Manage`, the access list `…AssignAccess`. A system fund cannot be deactivated (409).
 */
@Injectable({ providedIn: 'root' })
export class FundsApiService {
  private readonly http = inject(HttpClient);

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

  setActive(id: string, isActive: boolean) {
    return this.http.post<void>(`/api/finance/funds/${id}/status`, { isActive });
  }

  access(id: string) {
    return this.http.get<readonly FundAccessItem[]>(`/api/finance/funds/${id}/access`);
  }

  /** Replaces the whole access list with `employeeIds` (D-FIN-19). */
  setAccess(id: string, employeeIds: readonly string[]) {
    return this.http.put<void>(`/api/finance/funds/${id}/access`, { employeeIds });
  }
}
