import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { AccountDetail, AccountSummary, CreateAccountCommand, UpdateAccountRequest } from './models/account.model';

/**
 * W8. `/api/finance/accounts` — `Finance.Infrastructure/Endpoints/FundAccountCategoryEndpoints.cs` (`MapAccounts`).
 * Reads `Finance.Accounts.View`, writes `…Manage`. Out-of-scope ids are 404 `Finance.AccountNotFound`.
 */
@Injectable({ providedIn: 'root' })
export class AccountsApiService {
  private readonly http = inject(HttpClient);

  list(filters: { readonly fundId?: string | null; readonly type?: string | null; readonly activeOnly?: boolean } = {}) {
    const params: Record<string, string | boolean> = {};
    if (filters.fundId) params['fundId'] = filters.fundId;
    if (filters.type) params['type'] = filters.type;
    if (filters.activeOnly) params['activeOnly'] = true;
    return this.http.get<readonly AccountSummary[]>('/api/finance/accounts', { params });
  }

  get(id: string) {
    return this.http.get<AccountDetail>(`/api/finance/accounts/${id}`);
  }

  create(command: CreateAccountCommand) {
    return this.http.post<{ id: string }>('/api/finance/accounts', command);
  }

  update(id: string, request: UpdateAccountRequest) {
    return this.http.put<void>(`/api/finance/accounts/${id}`, request);
  }

  /** Deactivating needs a zero balance and no open document (409 `Finance.AccountNotEmpty`). */
  setActive(id: string, isActive: boolean) {
    return this.http.post<void>(`/api/finance/accounts/${id}/status`, { isActive });
  }

  /** «الخزينة الرئيسية»: marking a cash box takes the mark off the fund's other one (409 `Finance.MainBoxCashOnly`). */
  setMain(id: string, isMain: boolean) {
    return this.http.post<void>(`/api/finance/accounts/${id}/main`, { isMain });
  }
}
