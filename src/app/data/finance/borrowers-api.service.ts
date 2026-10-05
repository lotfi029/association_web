import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { BorrowerDetail, BorrowerItem, BorrowerRequest } from './models/loan-setup.model';
import { queryParams } from './r2-params';

/**
 * R2W1. `/api/finance/borrowers` — `LoanSetupEndpoints.cs:149-171`. Reads `Finance.Loans.View`; create, update, status
 * `Finance.Loans.Manage`. `409 Loan.NationalIdTaken` carries `extensions.borrowerId`. Pages 0-based (`X-Total-Count`).
 */
@Injectable({ providedIn: 'root' })
export class BorrowersApiService {
  private readonly http = inject(HttpClient);

  search(filters: { search?: string | null; centerId?: string | null; villageId?: string | null; includeInactive?: boolean; page?: number | null; pageSize?: number | null }) {
    return this.http.get<readonly BorrowerItem[]>('/api/finance/borrowers', { params: queryParams(filters) });
  }

  get(id: string) {
    return this.http.get<BorrowerDetail>(`/api/finance/borrowers/${id}`);
  }

  create(request: BorrowerRequest) {
    return this.http.post<{ id: string }>('/api/finance/borrowers', request);
  }

  update(id: string, request: BorrowerRequest) {
    return this.http.put<void>(`/api/finance/borrowers/${id}`, request);
  }

  setActive(id: string, isActive: boolean) {
    return this.http.post<void>(`/api/finance/borrowers/${id}/status`, { isActive });
  }
}
