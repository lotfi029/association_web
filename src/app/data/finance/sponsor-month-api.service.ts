import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map, type Observable } from 'rxjs';
import { totalCount } from '@util/server-paging';
import type {
  CreateMonthlySponsorshipRequest,
  CreatedSponsorship,
  SponsorLedgerLine,
  SponsorMonthDashboard,
  SponsorMonthDetail,
  SponsorMonthRow,
  SponsorPastMonth,
  SponsorPaymentRequest,
  FamilySponsorshipLine,
  SponsorPaymentResult,
  WaitingSponsorshipNeed,
} from './models/sponsor-month.model';

export interface Paged<T> {
  readonly items: readonly T[];
  readonly totalCount: number;
}

type Params = Readonly<Record<string, string | number | boolean>>;

/**
 * SPM (plan §6): the monthly sponsorship API. Reads are `Finance.Sponsorships.View`; payments
 * `Finance.Sponsorships.RecordPayment`; create/amend/pause/resume/end/cancel, apply-balance and credit cancel
 * `Finance.Sponsorships.Manage` (permission matrix, run state). Lists are a bare array + `X-Total-Count`, 1-based page.
 */
@Injectable({ providedIn: 'root' })
export class SponsorMonthApiService {
  private readonly http = inject(HttpClient);

  dashboard(params: Params = {}): Observable<SponsorMonthDashboard> {
    return this.http.get<SponsorMonthDashboard>('/api/finance/sponsorships/month', { params: { ...params } });
  }

  sponsors(params: Params): Observable<Paged<SponsorMonthRow>> {
    return this.paged<SponsorMonthRow>('/api/finance/sponsorships/month/sponsors', params);
  }

  sponsorMonth(supplierId: string, month?: string | null): Observable<SponsorMonthDetail> {
    return this.http.get<SponsorMonthDetail>(`/api/finance/sponsors/${supplierId}/month`, { params: month ? { month } : {} });
  }

  pastMonths(supplierId: string, take = 12): Observable<readonly SponsorPastMonth[]> {
    return this.http.get<readonly SponsorPastMonth[]>(`/api/finance/sponsors/${supplierId}/months`, { params: { take } });
  }

  ledger(supplierId: string, page: number, pageSize = 20): Observable<Paged<SponsorLedgerLine>> {
    return this.paged<SponsorLedgerLine>(`/api/finance/sponsors/${supplierId}/ledger`, { page, pageSize });
  }

  waiting(page: number, pageSize = 20): Observable<Paged<WaitingSponsorshipNeed>> {
    return this.paged<WaitingSponsorshipNeed>('/api/finance/sponsorship-needs/waiting', { page, pageSize });
  }

  /** The household's sponsorship lines with their coverage (Finance view; the wizard's step 2 and «تحويل إلى كفالة»). */
  familyLines(familyId: string): Observable<readonly FamilySponsorshipLine[]> {
    return this.http.get<readonly FamilySponsorshipLine[]>(`/api/finance/sponsorship-needs/family/${familyId}`);
  }

  /** «n بانتظار كافل» per household (`{ [familyId]: count }`). */
  waitingCounts(familyIds: readonly string[]): Observable<Readonly<Record<string, number>>> {
    return this.http.get<Readonly<Record<string, number>>>('/api/finance/sponsorship-needs/waiting-counts', { params: { familyIds: familyIds.join(',') } });
  }

  recordPayment(supplierId: string, body: SponsorPaymentRequest): Observable<SponsorPaymentResult> {
    return this.http.post<SponsorPaymentResult>(`/api/finance/sponsors/${supplierId}/payments`, body);
  }

  applyBalance(supplierId: string, body: { month: string; amount: number; fundId?: string | null }): Observable<{ id: string }> {
    return this.http.post<{ id: string }>(`/api/finance/sponsors/${supplierId}/apply-balance`, body);
  }

  cancelCredit(id: string): Observable<void> {
    return this.http.post<void>(`/api/finance/sponsor-credits/${id}/cancel`, {});
  }

  createMonthly(body: CreateMonthlySponsorshipRequest): Observable<CreatedSponsorship> {
    return this.http.post<CreatedSponsorship>('/api/finance/sponsorships', body);
  }

  /** Month-based actions of a Monthly sponsorship (the existing routes; months as `yyyy-MM-01`). */
  amend(id: string, amount: number, fromMonth: string): Observable<void> {
    return this.http.post<void>(`/api/finance/sponsorships/${id}/amend`, { amount, effectiveDate: fromMonth, makeOpenEnded: null });
  }

  pause(id: string, fromMonth: string): Observable<void> {
    return this.http.post<void>(`/api/finance/sponsorships/${id}/suspend`, { fromDate: fromMonth });
  }

  resume(id: string, month: string): Observable<void> {
    return this.http.post<void>(`/api/finance/sponsorships/${id}/resume`, {}, { params: { month } });
  }

  end(id: string, lastMonth: string, reason: string | null): Observable<void> {
    return this.http.post<void>(`/api/finance/sponsorships/${id}/end`, { reason, waiveRemaining: false }, { params: { lastMonth } });
  }

  cancel(id: string, lastMonth: string, reason: string): Observable<void> {
    return this.http.post<void>(`/api/finance/sponsorships/${id}/cancel`, { reason }, { params: { lastMonth } });
  }

  private paged<T>(url: string, params: Params): Observable<Paged<T>> {
    return this.http
      .get<readonly T[]>(url, { params: { ...params }, observe: 'response' })
      .pipe(map((res) => ({ items: res.body ?? [], totalCount: totalCount(res.headers, res.body?.length ?? 0) })));
  }
}
