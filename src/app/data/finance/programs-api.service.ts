import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  AddSponsorRequest,
  AddSupportEntryRequest,
  CreateProgramRequest,
  EnrollRequest,
  ProgramItemLookup,
  ProgramNeedLineOption,
  ProgramRequest,
  ProgramWarehouseLookup,
  ShareInput,
  SponsorCommitmentRequest,
  SupportEntryRequest,
} from './models/program.model';

/**
 * SE-1. `/api/finance/programs` — `Finance.Infrastructure/Endpoints/ProgramEndpoints.cs`. Reads `Finance.Programs.View`;
 * the program, its items and commitments `…Manage`; enrollments, shares and exits `…Enroll`. Fund-scoped: a program outside
 * the caller's funds is 404. A commitment or enrollment that belongs to a monthly sponsorship is changed only from it (409).
 */
@Injectable({ providedIn: 'root' })
export class ProgramsApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/finance/programs';

  create(request: CreateProgramRequest) {
    return this.http.post<{ id: string }>(this.base, request);
  }

  update(id: string, request: ProgramRequest) {
    return this.http.put<void>(`${this.base}/${id}`, request);
  }

  changeFund(id: string, fundId: string) {
    return this.http.put<void>(`${this.base}/${id}/fund`, { fundId });
  }

  /** `plan` | `activate` | `close` (a reason is required to close). */
  transition(id: string, action: 'plan' | 'activate' | 'close', reason: string | null = null) {
    return this.http.post<void>(`${this.base}/${id}/${action}`, { reason });
  }

  addItem(id: string, itemId: string, warehouseId: string, price: number | null) {
    return this.http.post<{ id: string }>(`${this.base}/${id}/items`, { itemId, warehouseId, price });
  }

  removeItem(id: string, rowId: string) {
    return this.http.delete<void>(`${this.base}/${id}/items/${rowId}`);
  }

  addSponsor(id: string, request: AddSponsorRequest) {
    return this.http.post<{ id: string }>(`${this.base}/${id}/sponsors`, request);
  }

  amendSponsor(id: string, sponsorId: string, request: SponsorCommitmentRequest) {
    return this.http.put<void>(`${this.base}/${id}/sponsors/${sponsorId}`, request);
  }

  sponsorAction(id: string, sponsorId: string, action: 'pause' | 'resume' | 'end', lastMonth: string | null = null) {
    return this.http.post<void>(`${this.base}/${id}/sponsors/${sponsorId}/${action}`, { lastMonth });
  }

  enroll(id: string, request: EnrollRequest) {
    return this.http.post<{ id: string }>(`${this.base}/${id}/enrollments`, request);
  }

  enrollmentAction(id: string, enrollmentId: string, action: 'activate' | 'pause' | 'resume') {
    return this.http.post<void>(`${this.base}/${id}/enrollments/${enrollmentId}/${action}`, {});
  }

  exit(id: string, enrollmentId: string, reason: string, settlement: 'ToPool' | 'ReduceSponsor') {
    return this.http.post<void>(`${this.base}/${id}/enrollments/${enrollmentId}/exit`, { reason, settlement });
  }

  setShares(id: string, enrollmentId: string, shares: readonly ShareInput[]) {
    return this.http.put<void>(`${this.base}/${id}/enrollments/${enrollmentId}/shares`, { shares });
  }

  /** Items for the goods list (`Programs.Manage`): search, or `ids` to resolve names. */
  items(query: { search?: string; ids?: readonly string[] }) {
    const params: Record<string, string | string[]> = {};
    if (query.search) params['search'] = query.search;
    if (query.ids?.length) params['ids'] = [...query.ids];
    return this.http.get<readonly ProgramItemLookup[]>(`${this.base}/lookups/items`, { params });
  }

  warehouses() {
    return this.http.get<readonly ProgramWarehouseLookup[]>(`${this.base}/lookups/warehouses`);
  }

  // SE-2: support entries (`Programs.Enroll`) and the enrolled family's open need lines.
  addEntry(id: string, request: AddSupportEntryRequest) {
    return this.http.post<{ id: string }>(`${this.base}/${id}/entries`, request);
  }

  updateEntry(id: string, entryId: string, request: SupportEntryRequest) {
    return this.http.put<void>(`${this.base}/${id}/entries/${entryId}`, request);
  }

  entryAction(id: string, entryId: string, action: 'pause' | 'resume' | 'end') {
    return this.http.post<void>(`${this.base}/${id}/entries/${entryId}/${action}`, {});
  }

  needLines(id: string, enrollmentId: string) {
    return this.http.get<readonly ProgramNeedLineOption[]>(`${this.base}/${id}/enrollments/${enrollmentId}/need-lines`);
  }
}
