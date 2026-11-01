import { HttpClient, HttpEvent } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { BeneficiaryAttachmentItem } from './models/beneficiary.model';

/**
 * BS-A3: a beneficiary's attachments — `Beneficiaries.Infrastructure/Endpoints/BeneficiaryAttachmentEndpoints.cs`.
 * Read with `Inventory.Beneficiaries.Attachments.View`, upload and remove with `.Manage` (the remove is BR-007 exception
 * #2: the row and the file go). The content route streams the file with the server's own content type and
 * `Content-Disposition` (`inline` for an image, `attachment` otherwise; RFC 6266 `filename*` for an Arabic name) — always
 * read as a blob through `HttpClient`, so the bearer token applies (an `<img src>` to the API would be a 401).
 */
@Injectable({ providedIn: 'root' })
export class BeneficiaryAttachmentsApiService {
  private readonly http = inject(HttpClient);

  list(beneficiaryId: string) {
    return this.http.get<readonly BeneficiaryAttachmentItem[]>(`/api/beneficiaries/${beneficiaryId}/attachments`);
  }

  /** Multipart `file` + `title`, with upload progress events. 413 `AttachmentTooLarge` (also a body-less 413 from a
   * proxy), 400 `AttachmentTypeNotAllowed` / `AttachmentContentMismatch` / `AttachmentFileRequired` / a title validation
   * error, 409 `AttachmentLimit`, 404 when the beneficiary went away meanwhile. */
  upload(beneficiaryId: string, file: File, title: string): Observable<HttpEvent<{ id: string }>> {
    const body = new FormData();
    body.append('title', title);
    body.append('file', file, file.name);
    return this.http.post<{ id: string }>(`/api/beneficiaries/${beneficiaryId}/attachments`, body, { observe: 'events', reportProgress: true });
  }

  contentUrl(beneficiaryId: string, attachmentId: string): string {
    return `/api/beneficiaries/${beneficiaryId}/attachments/${attachmentId}/content`;
  }

  content(beneficiaryId: string, attachmentId: string) {
    return this.http.get(this.contentUrl(beneficiaryId, attachmentId), { responseType: 'blob' });
  }

  remove(beneficiaryId: string, attachmentId: string) {
    return this.http.delete<void>(`/api/beneficiaries/${beneficiaryId}/attachments/${attachmentId}`);
  }
}
