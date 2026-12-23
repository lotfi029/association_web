import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import type { NeedPressDocument } from '@data/beneficiaries/models/need.model';
import { DocumentsApiService } from '@data/inventory/documents-api.service';
import { LendingApiService } from '@data/inventory/lending-api.service';

export interface MadeRow {
  readonly doc: NeedPressDocument;
  /** Why the chosen file did not finish it (the Draft is kept). */
  readonly problem: string | null;
}

/**
 * Finishes a Draft a press left waiting for its file: the pledge of a lending (then the hand-over), or the proof of a stock
 * issue (then the submit). Used by every window that presses needs, so the file is asked for where the press is confirmed.
 */
@Injectable({ providedIn: 'root' })
export class NeedPressFinish {
  private readonly documents = inject(DocumentsApiService);
  private readonly lendings = inject(LendingApiService);
  private readonly errors = inject(ErrorDisplayService);

  /** Uploads the required file and finishes the Draft; on any failure the Draft is kept and the reason shown. */
  async finish(doc: NeedPressDocument, file: File | null): Promise<MadeRow> {
    if (!file) return { doc, problem: null };
    try {
      if (doc.docType === 'Lending') {
        await firstValueFrom(this.lendings.uploadPledge(doc.id, file));
        await firstValueFrom(this.lendings.handOver(doc.id, null));
        return { doc: { ...doc, status: 'Active' }, problem: null };
      }
      const draft = await firstValueFrom(this.documents.getById(doc.id));
      await firstValueFrom(this.documents.uploadAttachment('StockIssue', doc.id, file, 'Proof', draft.version));
      const withFile = await firstValueFrom(this.documents.getById(doc.id));
      await firstValueFrom(this.documents.submit('StockIssue', doc.id, withFile.version));
      return { doc: { ...doc, status: 'Submitted' }, problem: null };
    } catch (e: unknown) {
      return { doc, problem: e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'حدث خطأ.' };
    }
  }
}
