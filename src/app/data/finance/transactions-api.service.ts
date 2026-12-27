import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { downloadFile } from '@core/http/download';
import type { FundConsent } from './fund-short';
import type {
  ChangeFundCommand,
  ChangeFundResult,
  CreateExpenseCommand,
  CreateFundTransferCommand,
  CreateIncomeCommand,
  CreateTransferCommand,
  TransactionDetail,
  TransactionFilters,
  TransactionHistoryItem,
  TransactionPage,
  UpdateTransactionRequest,
} from './models/transaction.model';

/**
 * W9. `/api/finance/transactions` & co. — `Finance.Infrastructure/Endpoints/TransactionEndpoints.cs`. Gates (callers gate
 * the call, never a 403): reads `Finance.Transactions.View`; create / edit a Draft / the attachment `…Create`; submit
 * `…Submit`; approve and reject `…Approve` (also the `/approvals` queue); cancel `…Cancel`; reverse and review
 * `…Reverse`. Scope is 404, state 409.
 */
@Injectable({ providedIn: 'root' })
export class TransactionsApiService {
  private readonly http = inject(HttpClient);

  /** The register's query string (also used by the page's `httpResource`). */
  static params(filters: TransactionFilters): HttpParams {
    let params = new HttpParams();
    const set = (key: string, value: string | number | boolean | null | undefined) => {
      if (value !== null && value !== undefined && value !== '') params = params.set(key, String(value));
    };
    set('type', filters.type);
    set('status', filters.status);
    set('source', filters.source);
    set('fundId', filters.fundId);
    set('accountId', filters.accountId);
    set('categoryId', filters.categoryId);
    set('from', filters.from);
    set('to', filters.to);
    set('needsReview', filters.needsReview);
    set('needsAction', filters.needsAction);
    set('search', filters.search?.trim());
    set('partyType', filters.partyType);
    set('partyId', filters.partyId);
    set('supplierId', filters.supplierId);
    set('createdByMe', filters.createdByMe);
    set('page', filters.page ?? 1);
    set('size', filters.size ?? 20);
    return params;
  }

  list(filters: TransactionFilters) {
    return this.http.get<TransactionPage>('/api/finance/transactions', { params: TransactionsApiService.params(filters) });
  }

  get(id: string) {
    return this.http.get<TransactionDetail>(`/api/finance/transactions/${id}`);
  }

  history(id: string) {
    return this.http.get<readonly TransactionHistoryItem[]>(`/api/finance/transactions/${id}/history`);
  }

  createIncome(command: CreateIncomeCommand) {
    return this.http.post<{ id: string }>('/api/finance/incomes', command);
  }

  createExpense(command: CreateExpenseCommand) {
    return this.http.post<{ id: string }>('/api/finance/expenses', command);
  }

  createTransfer(command: CreateTransferCommand) {
    return this.http.post<{ id: string }>('/api/finance/transfers', command);
  }

  /** Between two funds, on one account. */
  createFundTransfer(command: CreateFundTransferCommand) {
    return this.http.post<{ id: string }>('/api/finance/fund-transfers', command);
  }

  update(id: string, request: UpdateTransactionRequest) {
    return this.http.put<void>(`/api/finance/transactions/${id}`, request);
  }

  /** Moves Drafts to a running fund (`…Create` for the caller's own, `Finance.Funds.Manage` for any). A document that can't
   * move stays as it is and comes back with the reason; the rest move. */
  changeFund(command: ChangeFundCommand) {
    return this.http.post<ChangeFundResult>('/api/finance/transactions/change-fund', command);
  }

  /** A short fund answers 409 `Finance.FundShort` (`readFundShort`); `consent` is the user's answer to it. */
  submit(id: string, consent: FundConsent | null = null) {
    return this.http.post<void>(`/api/finance/transactions/${id}/submit`, consent ? { consent } : {});
  }

  cancel(id: string, reason: string | null) {
    return this.http.post<void>(`/api/finance/transactions/${id}/cancel`, { reason });
  }

  /** D-FIN-13: creates the Reversal document, dated today, and posts it in the same call, or nothing is made (`…Submit`
   * too). Returns its id. An API from before the one-step reversal ignores `post` and leaves a Draft. */
  reverse(id: string, reason: string, consent: FundConsent | null = null) {
    return this.http.post<{ id: string }>(`/api/finance/transactions/${id}/reverse`, { reason, post: true, ...(consent ? { consent } : {}) });
  }

  /** «تمت المراجعة»: clears a posted document's `needsReview` (204, idempotent). 409 for a Draft and for a loan
   * collection, which has its own route (`LoansApiService.reviewCollection`). */
  review(id: string) {
    return this.http.post<void>(`/api/finance/transactions/${id}/review`, {});
  }

  /** Draft only; multipart `file` (PDF or image; the server checks the real content). */
  uploadAttachment(id: string, file: File) {
    const body = new FormData();
    body.append('file', file, file.name);
    return this.http.put<void>(`/api/finance/transactions/${id}/attachment`, body);
  }

  /** Draft only — the product's «إزالة المرفق» (the file, not the document; BR-007 is about business rows). */
  removeAttachment(id: string) {
    return this.http.delete<void>(`/api/finance/transactions/${id}/attachment`);
  }

  downloadAttachment(id: string, fallbackName: string): Promise<void> {
    return downloadFile(this.http, `/api/finance/transactions/${id}/attachment`, { fallbackName });
  }
}
