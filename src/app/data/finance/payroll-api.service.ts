import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  PayrollAccountInput,
  PayrollFundAccounts,
  PayrollItem,
  PayrollLineInput,
  PayrollPostResult,
} from './models/payroll.model';
import { queryParams } from './r2-params';

/**
 * R2W1. `/api/finance/payroll` — `PayrollEndpoints.cs:21-47`. Reads `Finance.Payroll.View`; create, lines, no-payroll,
 * post, reverse `Finance.Payroll.Post`. No `fundId` (C3): a sheet spans funds, the API scopes by FundAccess. Post takes
 * one account per paying fund (A1): `409 Payroll.AccountFundMismatch` lists `extensions.funds`; `Finance.PeriodReconciled`
 * / `Finance.InsufficientBalance` name the fund in `extensions.fundNameAr`. A-5 `/{id}/accounts` (Payroll.Post, R2W-FU5).
 */
@Injectable({ providedIn: 'root' })
export class PayrollApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/finance/payroll';

  list(year: number | null) {
    return this.http.get<readonly PayrollItem[]>(this.base, { params: queryParams({ year }) });
  }
  get(id: string) {
    return this.http.get<PayrollItem>(`${this.base}/${id}`);
  }
  create(year: number, month: number) {
    return this.http.post<{ id: string }>(this.base, { year, month });
  }
  saveLines(id: string, lines: readonly PayrollLineInput[]) {
    return this.http.put<void>(`${this.base}/${id}/lines`, { lines });
  }
  noPayroll(id: string) {
    return this.http.post<void>(`${this.base}/${id}/no-payroll`, {});
  }
  /** A-5: the paying funds' accounts with `available` = balance − pending outflows. */
  accounts(id: string) {
    return this.http.get<readonly PayrollFundAccounts[]>(`${this.base}/${id}/accounts`);
  }
  post(id: string, accounts: readonly PayrollAccountInput[]) {
    return this.http.post<PayrollPostResult>(`${this.base}/${id}/post`, { accounts });
  }
  reverse(id: string, reason: string) {
    return this.http.post<void>(`${this.base}/${id}/reverse`, { reason });
  }
}
