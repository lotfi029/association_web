import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  AccountLookupItem,
  CategoryLookupItem,
  FinanceBeneficiaryLookupItem,
  FinanceEmployeeLookupItem,
  FinanceFamilyMemberLookupItem,
  FinanceKitchenLookupItem,
  FinanceLookupQuery,
  FinanceSeasonLookupItem,
} from './models/finance-lookup.model';

/**
 * W8. `/api/finance/lookups` — `Finance.Infrastructure/Endpoints/FinanceLookupAndSettingEndpoints.cs`. The pickers need
 * `Finance.Transactions.View` or `Finance.Sponsorships.View`; `employees` needs `Finance.Funds.AssignAccess` or
 * `Finance.Accounts.Manage`. Callers gate before calling (never a 403). `ids` go out as the repeated-key form.
 */
@Injectable({ providedIn: 'root' })
export class FinanceLookupsApiService {
  private readonly http = inject(HttpClient);

  accounts(query: { readonly fundId?: string | null; readonly type?: string | null; readonly search?: string | null } = {}) {
    let params = new HttpParams();
    if (query.fundId) params = params.set('fundId', query.fundId);
    if (query.type) params = params.set('type', query.type);
    if (query.search) params = params.set('search', query.search);
    return this.http.get<readonly AccountLookupItem[]>('/api/finance/lookups/accounts', { params });
  }

  categories(query: { readonly direction?: string | null; readonly fundId?: string | null } = {}) {
    let params = new HttpParams();
    if (query.direction) params = params.set('direction', query.direction);
    if (query.fundId) params = params.set('fundId', query.fundId);
    return this.http.get<readonly CategoryLookupItem[]>('/api/finance/lookups/categories', { params });
  }

  beneficiaries(query: FinanceLookupQuery) {
    return this.http.get<readonly FinanceBeneficiaryLookupItem[]>('/api/finance/lookups/beneficiaries', { params: lookupParams(query) });
  }

  /** FAM-A6: the sponsorship form's «الفرد المكفول» — `Finance.Sponsorships.Manage` only. 404 `Finance.BeneficiaryNotFound`
   * for an unknown family; `[]` for an inactive or merged one. */
  familyMembers(familyId: string) {
    return this.http.get<readonly FinanceFamilyMemberLookupItem[]>(`/api/finance/lookups/beneficiaries/${familyId}/members`);
  }

  kitchens(query: FinanceLookupQuery) {
    return this.http.get<readonly FinanceKitchenLookupItem[]>('/api/finance/lookups/kitchens', { params: lookupParams(query) });
  }

  seasons(query: FinanceLookupQuery & { readonly kitchenId?: string | null }) {
    let params = lookupParams(query);
    if (query.kitchenId) params = params.set('kitchenId', query.kitchenId);
    return this.http.get<readonly FinanceSeasonLookupItem[]>('/api/finance/lookups/seasons', { params });
  }

  /** WA (G-A1): `GET /api/finance/lookups/employees?search&ids&take`. */
  employees(query: FinanceLookupQuery) {
    return this.http.get<readonly FinanceEmployeeLookupItem[]>('/api/finance/lookups/employees', { params: lookupParams(query) });
  }
}

function lookupParams(query: FinanceLookupQuery): HttpParams {
  let params = new HttpParams();
  if (query.search) params = params.set('search', query.search);
  for (const id of (query.ids ?? []).slice(0, 200)) params = params.append('ids', id);
  if (query.take) params = params.set('take', query.take);
  return params;
}
