import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  DOCUMENT_ROUTES,
  type DocType,
  type DocumentCreated,
  type DocumentDetail,
  type DocumentHeaderInput,
  type DocumentLineInput,
  type DocumentListQuery,
  type DocumentPreview,
  type DocumentSummary,
  type ReceiveLineInput,
} from './models/document.model';
import { toParams } from './query-params';

/**
 * INV3-W1. The five V3 stock documents - one service, the type picks the route (`DOCUMENT_ROUTES`), API
 * `DocumentEndpoints.cs`. Gates: OB `OpeningBalances.*`; PR / SI / ST `StockEntries.*` (`Receive` = an ST's receiving
 * step); SA `StockCounts.*` (+ `Adjustments.Approve` above the threshold). Header, lines, delete, amend and return take
 * the type's Create permission. Lists are bare arrays + `X-Total-Count` (0-based `page`).
 */
@Injectable({ providedIn: 'root' })
export class DocumentsApiService {
  private readonly http = inject(HttpClient);

  private base(type: DocType): string {
    return `/api/inventory/${DOCUMENT_ROUTES[type]}`;
  }

  list(type: DocType, query: DocumentListQuery = {}) {
    return this.http.get<readonly DocumentSummary[]>(this.base(type), { params: toParams(query), observe: 'response' });
  }

  /** `/api/inventory/documents`: every type the caller can view (`docType` narrows). */
  listAll(query: DocumentListQuery & { readonly docType?: DocType } = {}) {
    return this.http.get<readonly DocumentSummary[]>('/api/inventory/documents', { params: toParams(query), observe: 'response' });
  }

  /** INV3-W AF-1: one document by id, whatever its type (the search and activity links carry no type). 404 for a type the
   * caller can't view, like one out of scope. */
  getById(id: string) {
    return this.http.get<DocumentDetail>(`/api/inventory/documents/${id}`);
  }

  get(type: DocType, id: string) {
    return this.http.get<DocumentDetail>(`${this.base(type)}/${id}`);
  }

  /** The «الأثر على المخزون» panel of a saved document. */
  preview(type: DocType, id: string) {
    return this.http.get<DocumentPreview>(`${this.base(type)}/${id}/preview`);
  }

  create(type: DocType, header: DocumentHeaderInput, lines: readonly DocumentLineInput[] | null = null) {
    return this.http.post<DocumentCreated>(this.base(type), { header, lines });
  }

  updateHeader(type: DocType, id: string, header: DocumentHeaderInput) {
    return this.http.put<void>(`${this.base(type)}/${id}`, header);
  }

  /** Replaces every line of a Draft. */
  replaceLines(type: DocType, id: string, lines: readonly DocumentLineInput[]) {
    return this.http.put<void>(`${this.base(type)}/${id}/lines`, { lines });
  }

  /** A Draft only (soft delete). */
  delete(type: DocType, id: string) {
    return this.http.delete<void>(`${this.base(type)}/${id}`);
  }

  submit(type: DocType, id: string) {
    return this.http.post<DocumentCreated>(`${this.base(type)}/${id}/submit`, {});
  }

  /** A submitted document; reason required (reversal rows at the original rates). */
  cancel(type: DocType, id: string, reason: string) {
    return this.http.post<DocumentCreated>(`${this.base(type)}/${id}/cancel`, { reason });
  }

  /** A new Draft `<number>-n` copying a cancelled document. */
  amend(type: DocType, id: string) {
    return this.http.post<DocumentCreated>(`${this.base(type)}/${id}/amend`, {});
  }

  /** PR or SI: a return Draft against a submitted document. */
  createReturn(type: 'PurchaseReceipt' | 'StockIssue', id: string) {
    return this.http.post<DocumentCreated>(`${this.base(type)}/${id}/return`, {});
  }

  /** ST two-step: Draft → InTransit. */
  dispatch(id: string) {
    return this.http.post<DocumentCreated>(`${this.base('StockTransfer')}/${id}/dispatch`, {});
  }

  /** ST two-step: InTransit → Submitted; a short line needs `shortfallReason`. */
  receive(id: string, lines: readonly ReceiveLineInput[] | null, shortfallReason: string | null) {
    return this.http.post<DocumentCreated>(`${this.base('StockTransfer')}/${id}/receive`, { lines, shortfallReason });
  }

  /** SA: load lines (every item with stock in the warehouse, a group's, or the picked items) with a system snapshot. */
  loadLines(id: string, groupId: string | null, itemIds: readonly string[] | null) {
    return this.http.post<{ lines: number }>(`${this.base('StockAdjustment')}/${id}/load-lines`, { groupId, itemIds });
  }

  uploadAttachment(type: DocType, id: string, file: File, kind = 'Proof') {
    const body = new FormData();
    body.append('file', file);
    body.append('kind', kind);
    return this.http.post<{ id: string }>(`${this.base(type)}/${id}/attachments`, body);
  }

  removeAttachment(type: DocType, id: string, attachmentId: string) {
    return this.http.delete<void>(`${this.base(type)}/${id}/attachments/${attachmentId}`);
  }

  downloadAttachment(type: DocType, id: string, attachmentId: string) {
    return this.http.get(`${this.base(type)}/${id}/attachments/${attachmentId}/download`, { responseType: 'blob' });
  }
}
