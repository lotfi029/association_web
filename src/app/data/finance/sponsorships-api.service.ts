import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  AmendSponsorshipRequest,
  CompleteSponsorshipRequest,
  RecordSponsorshipPaymentRequest,
  SponsorSettingsItem,
  SponsorSettingsRequest,
  SponsorshipDetail,
  SponsorshipListQuery,
  SponsorshipPage,
  SponsorshipRequest,
  SponsorshipSummary,
} from './models/sponsorship.model';

/**
 * W10. `/api/finance/sponsorships`, `/beneficiaries/{id}/sponsorships`, `/sponsors/{supplierId}/sponsorships|settings` —
 * `Finance.Infrastructure/Endpoints/SponsorshipEndpoints.cs`. Reads `Finance.Sponsorships.View`; writes and the sponsor
 * settings (GET too) `…Manage`; payments `…RecordPayment`. A payment's approval is the ordinary
 * `POST /api/finance/transactions/{id}/approve` (W9's screens). Callers gate before calling (never a 403).
 */
@Injectable({ providedIn: 'root' })
export class SponsorshipsApiService {
  private readonly http = inject(HttpClient);

  list(query: SponsorshipListQuery = {}) {
    return this.http.get<SponsorshipPage>('/api/finance/sponsorships', { params: listParams(query) });
  }

  get(id: string) {
    return this.http.get<SponsorshipDetail>(`/api/finance/sponsorships/${id}`);
  }

  create(request: SponsorshipRequest) {
    return this.http.post<{ id: string }>('/api/finance/sponsorships', request);
  }

  /** Draft only (409 `Sponsorship.InvalidTransition` otherwise). */
  update(id: string, request: SponsorshipRequest) {
    return this.http.put<void>(`/api/finance/sponsorships/${id}`, request);
  }

  activate(id: string) {
    return this.http.post<void>(`/api/finance/sponsorships/${id}/activate`, {});
  }

  amend(id: string, request: AmendSponsorshipRequest) {
    return this.http.post<void>(`/api/finance/sponsorships/${id}/amend`, request);
  }

  suspend(id: string, fromDate: string) {
    return this.http.post<void>(`/api/finance/sponsorships/${id}/suspend`, { fromDate });
  }

  resume(id: string) {
    return this.http.post<void>(`/api/finance/sponsorships/${id}/resume`, {});
  }

  cancel(id: string, reason: string) {
    return this.http.post<void>(`/api/finance/sponsorships/${id}/cancel`, { reason });
  }

  complete(id: string, request: CompleteSponsorshipRequest) {
    return this.http.post<void>(`/api/finance/sponsorships/${id}/complete`, request);
  }

  /** Creates a PendingApproval income; returns its transaction id. */
  recordPayment(id: string, request: RecordSponsorshipPaymentRequest) {
    return this.http.post<{ id: string }>(`/api/finance/sponsorships/${id}/payments`, request);
  }

  byBeneficiary(beneficiaryId: string) {
    return this.http.get<readonly SponsorshipSummary[]>(`/api/finance/beneficiaries/${beneficiaryId}/sponsorships`);
  }

  bySponsor(supplierId: string) {
    return this.http.get<readonly SponsorshipSummary[]>(`/api/finance/sponsors/${supplierId}/sponsorships`);
  }

  /** `…Manage` (the read too). 404 `Sponsorship.NotFound` when a sponsorship of this sponsor is outside the caller's funds. */
  settings(supplierId: string) {
    return this.http.get<SponsorSettingsItem>(`/api/finance/sponsors/${supplierId}/settings`);
  }

  setSettings(supplierId: string, request: SponsorSettingsRequest) {
    return this.http.put<void>(`/api/finance/sponsors/${supplierId}/settings`, request);
  }
}

function listParams(query: SponsorshipListQuery): HttpParams {
  let params = new HttpParams();
  if (query.status) params = params.set('status', query.status);
  if (query.sponsorId) params = params.set('sponsorId', query.sponsorId);
  if (query.beneficiaryId) params = params.set('beneficiaryId', query.beneficiaryId);
  if (query.memberId) params = params.set('memberId', query.memberId);
  if (query.overdueOnly) params = params.set('overdueOnly', true);
  if (query.page) params = params.set('page', query.page);
  if (query.size) params = params.set('size', query.size);
  return params;
}
