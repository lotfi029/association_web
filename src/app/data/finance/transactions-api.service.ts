import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { downloadFile } from '@core/http/download';
import type {
  CreateExpenseCommand,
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
 * `…Submit`; approve and reject `…Approve` (also the `/approvals` queue); cancel `…Cancel`; reverse `…Reverse`. Scope is
 * 404, state 409.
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
    set('fundId', filters.fundId);
    set('accountId', filters.accountId);
    set('categoryId', filters.categoryId);
    set('kitchenId', filters.kitchenId);
    set('seasonId', filters.seasonId);
    set('from', filters.from);
    set('to', filters.to);
    set('needsReview', filters.needsReview);
    set('search', filters.search?.trim());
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

  /** My approval queue (`Finance.Transactions.Approve`): PendingApproval in scope, my own excluded under
   * `RequireDifferentApprover`, oldest first. */
  approvals(page = 1, size = 50) {
    return this.http.get<TransactionPage>('/api/finance/approvals', { params: { page, size } });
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

  update(id: string, request: UpdateTransactionRequest) {
    return this.http.put<void>(`/api/finance/transactions/${id}`, request);
  }

  submit(id: string) {
    return this.http.post<void>(`/api/finance/transactions/${id}/submit`, {});
  }

  approve(id: string) {
    return this.http.post<{ id: string }>(`/api/finance/transactions/${id}/approve`, {});
  }

  reject(id: string, reason: string) {
    return this.http.post<void>(`/api/finance/transactions/${id}/reject`, { reason });
  }

  cancel(id: string, reason: string | null) {
    return this.http.post<void>(`/api/finance/transactions/${id}/cancel`, { reason });
  }

  /** D-FIN-13: creates the Reversal document (PendingApproval, dated today) and returns its id. */
  reverse(id: string, reason: string) {
    return this.http.post<{ id: string }>(`/api/finance/transactions/${id}/reverse`, { reason });
  }

  /** RVF (H2): the «خصم من الرصيد» credits reversing this sponsor payment would cancel (gated like reverse). */
  sponsorReversalImpact(id: string) {
    return this.http.get<{
      readonly isSponsorPayment: boolean;
      readonly creditsToCancel: readonly { readonly creditId: string; readonly month: string; readonly monthAr: string; readonly amount: number }[];
    }>(`/api/finance/transactions/${id}/sponsor-reversal-impact`);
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
