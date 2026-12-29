import { HttpClient, HttpHeaders } from '@angular/common/http';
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
  type FamilyIssueItem,
  type ReceiveLineInput,
} from './models/document.model';
import { type Observable, map } from 'rxjs';
import { toParams } from './query-params';
import { totalCount } from '@util/server-paging';

/** A write's answer plus the document's new version (`ETag`), so the next write can chain without a re-read. */
export interface VersionedResult<T> {
  readonly body: T;
  readonly version: string | null;
}

/** `"123"` or `W/"123"` → `123`; anything else → null. */
export function versionFromEtag(etag: string | null): string | null {
  const m = /^(?:W\/)?"?([0-9]+)"?$/.exec(etag?.trim() ?? '');
  return m ? m[1] : null;
}

/**
 * INV3-W1. The five V3 stock documents - one service, the type picks the route (`DOCUMENT_ROUTES`), API
 * `DocumentEndpoints.cs`. Gates: OB `OpeningBalances.*`; PR / SI / ST `StockEntries.*` (`Receive` = an ST's receiving
 * step); SA `StockCounts.*` (no approval threshold, NOAPP). Header, lines, delete, amend and return take
 * the type's Create permission. Lists are bare arrays + `X-Total-Count` (0-based `page`).
 */
@Injectable({ providedIn: 'root' })
export class DocumentsApiService {
  private readonly http = inject(HttpClient);

  private base(type: DocType): string {
    return `/api/inventory/${DOCUMENT_ROUTES[type]}`;
  }

  list(type: DocType, query: DocumentListQuery = {}) {
    return this.http.get<readonly DocumentSummary[]>(this.base(type), {
      params: toParams(query),
      observe: 'response',
    });
  }

  /** `/api/inventory/documents`: every type the caller can view (`docType` narrows). */
  listAll(query: DocumentListQuery & { readonly docType?: DocType } = {}) {
    return this.http.get<readonly DocumentSummary[]>('/api/inventory/documents', {
      params: toParams(query),
      observe: 'response',
    });
  }

  /** INV3-W AF-4: a family's submitted / cancelled issues and their returns across every warehouse (`StockEntries.View`),
   * newest first, 0-based. */
  familyIssues(
    familyId: string,
    page = 0,
    pageSize = 50,
  ): Observable<{ readonly items: readonly FamilyIssueItem[]; readonly totalCount: number }> {
    return this.http
      .get<readonly FamilyIssueItem[]>(`/api/inventory/families/${familyId}/issues`, {
        params: toParams({ page, pageSize }),
        observe: 'response',
      })
      .pipe(
        map((res) => ({
          items: res.body ?? [],
          totalCount: totalCount(res.headers, (res.body ?? []).length),
        })),
      );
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

  /** association_docs#238: the same for a document that is only typed (the type's Create permission). Nothing is saved. A return
   * names the document it takes back from (association_docs#239). */
  previewDraft(
    type: DocType,
    header: DocumentHeaderInput,
    lines: readonly DocumentLineInput[],
    returnAgainstId: string | null = null,
  ) {
    return this.http.post<DocumentPreview>(`${this.base(type)}/preview`, {
      header,
      lines,
      returnAgainstId,
    });
  }

  create(
    type: DocType,
    header: DocumentHeaderInput,
    lines: readonly DocumentLineInput[] | null = null,
  ) {
    return this.http.post<DocumentCreated>(this.base(type), { header, lines });
  }

  /**
   * INV3-W AF-8: every write on an existing document names the version it was made from (`If-Match`, the detail's
   * `version`) and answers the new one (`ETag`). A stale version is 409 `Doc.Stale`. `version` null sends no header (no
   * check) - only for a document the screen has never read.
   */
  private write<T>(
    method: 'POST' | 'PUT' | 'DELETE',
    url: string,
    version: string | null,
    body?: unknown,
  ): Observable<VersionedResult<T>> {
    const headers = version === null ? undefined : new HttpHeaders({ 'If-Match': `"${version}"` });
    return this.http
      .request<T>(method, url, { body, headers, observe: 'response' })
      .pipe(map((r) => ({ body: r.body as T, version: versionFromEtag(r.headers.get('ETag')) })));
  }

  updateHeader(type: DocType, id: string, header: DocumentHeaderInput, version: string | null) {
    return this.write<void>('PUT', `${this.base(type)}/${id}`, version, header);
  }

  /** Replaces every line of a Draft. */
  replaceLines(
    type: DocType,
    id: string,
    lines: readonly DocumentLineInput[],
    version: string | null,
  ) {
    return this.write<void>('PUT', `${this.base(type)}/${id}/lines`, version, { lines });
  }

  /** A Draft only (soft delete). */
  delete(type: DocType, id: string, version: string | null) {
    return this.write<void>('DELETE', `${this.base(type)}/${id}`, version);
  }

  submit(type: DocType, id: string, version: string | null) {
    return this.write<DocumentCreated>('POST', `${this.base(type)}/${id}/submit`, version, {});
  }

  /** A submitted document; reason required (reversal rows at the original rates). */
  cancel(type: DocType, id: string, reason: string, version: string | null) {
    return this.write<DocumentCreated>('POST', `${this.base(type)}/${id}/cancel`, version, {
      reason,
    });
  }

  /** A new Draft `<number>-n` copying a cancelled document. */
  amend(type: DocType, id: string, version: string | null) {
    return this.write<DocumentCreated>('POST', `${this.base(type)}/${id}/amend`, version, {});
  }

  /** PR or SI: a return Draft against a submitted document. */
  createReturn(type: 'PurchaseReceipt' | 'StockIssue', id: string, version: string | null) {
    return this.write<DocumentCreated>('POST', `${this.base(type)}/${id}/return`, version, {});
  }

  /** ST two-step: Draft → InTransit. */
  dispatch(id: string, version: string | null) {
    return this.write<DocumentCreated>(
      'POST',
      `${this.base('StockTransfer')}/${id}/dispatch`,
      version,
      {},
    );
  }

  /** ST two-step: InTransit → Submitted; a short line needs `shortfallReason`. */
  receive(
    id: string,
    lines: readonly ReceiveLineInput[] | null,
    shortfallReason: string | null,
    version: string | null,
  ) {
    return this.write<DocumentCreated>(
      'POST',
      `${this.base('StockTransfer')}/${id}/receive`,
      version,
      { lines, shortfallReason },
    );
  }

  /** SA: load lines (every item with stock in the warehouse, a group's, or the picked items) with a system snapshot. */
  loadLines(
    id: string,
    groupId: string | null,
    itemIds: readonly string[] | null,
    version: string | null,
  ) {
    return this.write<{ lines: number }>(
      'POST',
      `${this.base('StockAdjustment')}/${id}/load-lines`,
      version,
      { groupId, itemIds },
    );
  }

  uploadAttachment(type: DocType, id: string, file: File, kind: string, version: string | null) {
    const body = new FormData();
    body.append('file', file);
    body.append('kind', kind);
    return this.write<{ id: string }>(
      'POST',
      `${this.base(type)}/${id}/attachments`,
      version,
      body,
    );
  }

  removeAttachment(type: DocType, id: string, attachmentId: string, version: string | null) {
    return this.write<void>(
      'DELETE',
      `${this.base(type)}/${id}/attachments/${attachmentId}`,
      version,
    );
  }

  /** For `downloadFile` (the page names the file; a refusal arrives as a Blob - `withParsedBlobError`). */
  attachmentUrl(type: DocType, id: string, attachmentId: string): string {
    return `${this.base(type)}/${id}/attachments/${attachmentId}/download`;
  }

  downloadAttachment(type: DocType, id: string, attachmentId: string) {
    return this.http.get(`${this.base(type)}/${id}/attachments/${attachmentId}/download`, {
      responseType: 'blob',
    });
  }
}
