import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { downloadFile } from '@core/http/download';
import type { FundConsent } from './fund-short';
import type {
  CollectionRequest,
  ContactRequest,
  LoanCollectionPreview,
  LoanCollectionResult,
  LoanContactItem,
  LoanDashboard,
  LoanDetail,
  LoanDocumentResult,
  LoanFundSummary,
  LoanListFilters,
  LoanListItem,
  OpeningRequest,
  PayoutRequest,
  RegisterLoanCommand,
  RegisterOpeningLoanCommand,
  UpdateLoanRequest,
} from './models/loan.model';
import { queryParams } from './r2-params';

/**
 * R2W1. `/api/finance/loans` — `Finance.Infrastructure/Endpoints/LoanEndpoints.cs`. Gates (callers gate the call like its
 * button, never a 403):
 * - reads (list, CSV, get, dashboard, fund summary, contacts, a write-off's file): `Finance.Loans.View` (CSV also
 *   `Finance.Reports.Export`);
 * - register, update, cancel, payout and posting a waiting one, review a collection: `Finance.Loans.Manage`;
 * - preview, collect, add a contact: `Finance.Loans.Collect`;
 * - write off: `Finance.Loans.WriteOff` and `…Manage`; reverse it: `…Manage` and one of `Finance.Entries.Create` / `…Free`.
 * Loans are scoped by the caller's FundAccess to the loan fund (404 out of scope); the list pages 0-based with
 * `X-Total-Count`. R2W-FU (API master f8110ac): A-2 `/pending`, A-3 `/collections`, I-1 `/opening`.
 */
@Injectable({ providedIn: 'root' })
export class LoansApiService {
  private readonly http = inject(HttpClient);

  list(filters: LoanListFilters) {
    return this.http.get<readonly LoanListItem[]>('/api/finance/loans', { params: queryParams(filters), observe: 'response' });
  }

  exportCsv(filters: LoanListFilters): Promise<void> {
    return downloadFile(this.http, '/api/finance/loans', { params: queryParams({ ...filters, page: null, pageSize: null, format: 'csv' }), fallbackName: 'loans.csv' });
  }

  get(id: string) {
    return this.http.get<LoanDetail>(`/api/finance/loans/${id}`);
  }

  register(command: RegisterLoanCommand) {
    return this.http.post<{ id: string }>('/api/finance/loans', command);
  }

  /** I-1 (Loans.Setup): an existing loan with what was collected before the system — no payout. */
  registerOpening(command: RegisterOpeningLoanCommand) {
    return this.http.post<{ id: string }>('/api/finance/loans/opening', command);
  }

  /** I-1 (Loans.Setup): 409 `Loan.OpeningLocked` once a collection or a write-off exists. */
  updateOpening(id: string, request: OpeningRequest) {
    return this.http.put<void>(`/api/finance/loans/${id}/opening`, request);
  }

  update(id: string, request: UpdateLoanRequest) {
    return this.http.put<void>(`/api/finance/loans/${id}`, request);
  }

  /** NOAPP: «تفعيل» an AwaitingApproval (concurrent) loan, or an opening loan, in one step (`Loans.Manage`). */
  activate(id: string) {
    return this.http.post<void>(`/api/finance/loans/${id}/activate`, {});
  }

  cancel(id: string, reason: string) {
    return this.http.post<void>(`/api/finance/loans/${id}/cancel`, { reason });
  }

  payout(id: string, request: PayoutRequest) {
    return this.http.post<LoanDocumentResult>(`/api/finance/loans/${id}/payout`, request);
  }

  /** Posts the payout that waits as a Draft (the loan is PayoutPending), from `accountId` when given, else from its own account. */
  postPayout(id: string, accountId: string | null = null, consent: FundConsent | null = null) {
    return this.http.post<void>(`/api/finance/loans/${id}/payout/post`, accountId || consent ? { accountId, consent } : null);
  }

  dashboard(centerId: string | null, villageId: string | null) {
    return this.http.get<LoanDashboard>('/api/finance/loans/dashboard', { params: queryParams({ centerId, villageId }) });
  }

  fundSummary(from: string | null, to: string | null, accountId: string | null) {
    return this.http.get<LoanFundSummary>('/api/finance/loans/fund-summary', { params: queryParams({ from, to, accountId }) });
  }

  preview(id: string, amount: number, date: string | null) {
    return this.http.get<LoanCollectionPreview>(`/api/finance/loans/${id}/collections/preview`, { params: queryParams({ amount, date }) });
  }

  collect(id: string, request: CollectionRequest) {
    return this.http.post<LoanCollectionResult>(`/api/finance/loans/${id}/collections`, request);
  }

  reviewCollection(transactionId: string) {
    return this.http.post<void>(`/api/finance/loans/collections/${transactionId}/review`, {});
  }

  contacts(id: string) {
    return this.http.get<readonly LoanContactItem[]>(`/api/finance/loans/${id}/contacts`);
  }

  addContact(id: string, request: ContactRequest) {
    return this.http.post<{ id: string }>(`/api/finance/loans/${id}/contacts`, request);
  }

  /** `multipart/form-data`: `reason` and an optional `file`. Writes off all that remains, at once. */
  writeOff(id: string, reason: string, file: File | null) {
    const body = new FormData();
    body.append('reason', reason);
    if (file) body.append('file', file, file.name);
    return this.http.post<{ id: string }>(`/api/finance/loans/${id}/write-off`, body);
  }

  reverseWriteOff(id: string, writeOffId: string, reason: string) {
    return this.http.post<void>(`/api/finance/loans/${id}/write-offs/${writeOffId}/reverse`, { reason });
  }

  downloadWriteOffFile(id: string, writeOffId: string, fallbackName: string): Promise<void> {
    return downloadFile(this.http, `/api/finance/loans/${id}/write-offs/${writeOffId}/attachment`, { fallbackName });
  }
}
