import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { downloadFile } from '@core/http/download';
import type { EntryFilters, EntryInput, EntryItem, EntryPreview, OpenAmountItem } from './models/entry.model';
import { queryParams } from './r2-params';

/**
 * R2W1. `/api/finance/entries` — `EntryEndpoints.cs:31-99`. Reads (register, CSV with Reports.Export, one entry, open
 * amounts, the attachment): `Finance.Entries.View`; preview, create, edit, submit, reverse, attachment: `Entries.Create`
 * or `Entries.Free` (E5/E6 need `Free`, else 403 `Entry.NotPermitted`); approve, reject: `Entries.Approve`; cancel: any of
 * the three. Fund-scoped: the lists pass the header fund (`fundId`), a 404 reads «غير موجود أو خارج صناديقك».
 */
@Injectable({ providedIn: 'root' })
export class EntriesApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/finance/entries';

  list(filters: EntryFilters) {
    return this.http.get<readonly EntryItem[]>(this.base, { params: queryParams(filters), observe: 'response' });
  }
  exportCsv(filters: EntryFilters): Promise<void> {
    return downloadFile(this.http, this.base, { params: queryParams({ ...filters, page: null, pageSize: null, format: 'csv' }), fallbackName: 'entries.csv' });
  }
  get(id: string) {
    return this.http.get<EntryItem>(`${this.base}/${id}`);
  }
  open(side: 'weOwe' | 'owedToUs', fundId: string | null) {
    return this.http.get<readonly OpenAmountItem[]>(`${this.base}/open`, { params: queryParams({ side, fundId }) });
  }
  preview(entry: EntryInput) {
    return this.http.post<EntryPreview>(`${this.base}/preview`, entry);
  }
  create(entry: EntryInput) {
    return this.http.post<{ id: string }>(this.base, entry);
  }
  update(id: string, entry: EntryInput) {
    return this.http.put<void>(`${this.base}/${id}`, entry);
  }
  submit(id: string) {
    return this.http.post<void>(`${this.base}/${id}/submit`, {});
  }
  approve(id: string) {
    return this.http.post<void>(`${this.base}/${id}/approve`, {});
  }
  reject(id: string, reason: string) {
    return this.http.post<void>(`${this.base}/${id}/reject`, { reason });
  }
  cancel(id: string) {
    return this.http.post<void>(`${this.base}/${id}/cancel`, {});
  }
  reverse(id: string, reason: string) {
    return this.http.post<{ id: string }>(`${this.base}/${id}/reverse`, { reason });
  }
  uploadAttachment(id: string, file: File) {
    const body = new FormData();
    body.append('file', file, file.name);
    return this.http.put<void>(`${this.base}/${id}/attachment`, body);
  }
  downloadAttachment(id: string, fallbackName: string): Promise<void> {
    return downloadFile(this.http, `${this.base}/${id}/attachment`, { fallbackName });
  }
}
