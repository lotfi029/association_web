import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { FundConsent } from './fund-short';
import type {
  CashCountLineInput,
  CreateReconciliationCommand,
  ReconciliationApproved,
  ReconciliationCandidate,
  ReconciliationDetail,
  ReconciliationPage,
} from './models/reconciliation.model';

/**
 * W11. `/api/finance/reconciliations` — `Finance.Infrastructure/Endpoints/ReconciliationEndpoints.cs`. Reads
 * `Finance.Reconciliation.View`; create / cash-count / statement-balance / cleared-items / submit / return-to-draft /
 * cancel `…Prepare`; approve `…Approve`. Callers gate before calling (never a 403).
 */
@Injectable({ providedIn: 'root' })
export class ReconciliationsApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/finance/reconciliations';

  list(filters: { readonly accountId?: string | null; readonly status?: string | null; readonly createdByMe?: boolean; readonly page?: number; readonly size?: number } = {}) {
    const params: Record<string, string | number | boolean> = { page: filters.page ?? 1, size: filters.size ?? 20 };
    if (filters.accountId) params['accountId'] = filters.accountId;
    if (filters.status) params['status'] = filters.status;
    if (filters.createdByMe) params['createdByMe'] = true;
    return this.http.get<ReconciliationPage>(this.base, { params });
  }

  get(id: string) {
    return this.http.get<ReconciliationDetail>(`${this.base}/${id}`);
  }

  candidates(id: string) {
    return this.http.get<readonly ReconciliationCandidate[]>(`${this.base}/${id}/candidates`);
  }

  create(command: CreateReconciliationCommand) {
    return this.http.post<{ id: string }>(this.base, command);
  }

  /** Replaces the Draft cash count's lines (each denomination once, in `Finance.CashDenominations`). */
  setCashCount(id: string, lines: readonly CashCountLineInput[]) {
    return this.http.put<void>(`${this.base}/${id}/cash-count`, { lines });
  }

  setStatementBalance(id: string, statementBalance: number) {
    return this.http.put<void>(`${this.base}/${id}/statement-balance`, { statementBalance });
  }

  /** Replaces the set of ledger rows this Draft bank reconciliation marks cleared. */
  setClearedItems(id: string, ledgerEntryIds: readonly string[]) {
    return this.http.put<void>(`${this.base}/${id}/cleared-items`, { ledgerEntryIds });
  }

  /** NOAPP: posts at once (Draft, or PendingApproval left from before) and answers the posted adjustment. A non-zero
   * difference needs a reason (400 `Reconciliation.ReasonRequired`); `fundId` is the fund it goes to (null: the general one); `consent` answers a program's pocket that is short. */
  submit(id: string, reason: string | null, fundId: string | null = null, consent: FundConsent | null = null) {
    return this.http.post<ReconciliationApproved>(`${this.base}/${id}/submit`, { reason, fundId, ...(consent ? { consent } : {}) });
  }

  /** PendingApproval → Draft — the way out of 409 `Reconciliation.SnapshotChanged`. */
  returnToDraft(id: string) {
    return this.http.post<void>(`${this.base}/${id}/return-to-draft`, {});
  }


  cancel(id: string, reason: string | null) {
    return this.http.post<void>(`${this.base}/${id}/cancel`, { reason });
  }
}
