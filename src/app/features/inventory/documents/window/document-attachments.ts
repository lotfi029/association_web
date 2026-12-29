import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, input, linkedSignal, output, signal } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { withParsedBlobError } from '@core/http/blob-error';
import { downloadFile } from '@core/http/download';
import { PermissionService } from '@core/permissions/permission.service';
import { DocumentsApiService } from '@data/inventory/documents-api.service';
import type { DocumentAttachment, DocumentDetail } from '@data/inventory/models/document.model';
import { AmsButton } from '@ui/button/button';
import { AmsField } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { ToastBus } from '@util/toast-bus';
import { ATTACHMENT_KINDS, attachmentKindText, DOC_GATES } from '../shared/document-rules';

/** The papers of one document: added and removed while it is a draft, with the type's attach permission; downloaded by whoever sees it. */
@Component({
  selector: 'app-document-attachments',
  imports: [AmsButton, AmsField, AmsFileDrop],
  template: `
    @if (doc().attachments.length || canAttach()) {
      <section class="block" aria-label="المرفقات" data-testid="doc-attachments">
        <h2 class="section-h">المرفقات</h2>
        @for (a of doc().attachments; track a.id) {
          <div class="file">
            <span><strong>{{ kindText(a.kind) }}</strong> · <bdi>{{ a.originalName }}</bdi></span>
            <span class="file__buttons">
              <ams-button variant="ghost" [disabled]="busy()" (click)="download(a)">تنزيل</ams-button>
              @if (canAttach()) {
                <ams-button variant="ghost" data-testid="doc-attachment-remove" [disabled]="busy()" (click)="remove(a)">إزالة</ams-button>
              }
            </span>
          </div>
        }
        @if (canAttach()) {
          <ams-field label="نوع المرفق" kind="select" [options]="kinds" [value]="kind()" (valueChange)="kind.set($event || 'Other')" />
          <!-- A new box after each upload: the one before still shows the file it sent. -->
          @for (n of [uploads()]; track n) {
            <ams-file-drop data-testid="doc-attachment-drop" label="أرفق ملفًا: صوّره أو اختره" [disabled]="busy()" (fileSelected)="upload($event)" />
          }
        }
        @if (error(); as e) {
          <p class="refusal" role="alert">{{ e }}</p>
        }
      </section>
    }
  `,
  styleUrl: './document-parts.scss',
})
export class DocumentAttachments {
  private readonly api = inject(DocumentsApiService);
  private readonly http = inject(HttpClient);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  private readonly destroyed = inject(DestroyRef);

  readonly doc = input.required<DocumentDetail>();
  /** Something was tried here: the document is read again. */
  readonly changed = output<void>();

  protected readonly kinds = ATTACHMENT_KINDS;
  protected readonly kindText = attachmentKindText;
  protected readonly busy = signal(false);
  protected readonly uploads = signal(0);
  private readonly id = computed(() => this.doc().header.id);
  protected readonly error = linkedSignal<string, string | null>({ source: this.id, computation: () => null });
  /** An issue to somebody asks for the proof that it was received. */
  protected readonly kind = linkedSignal<string, string>({
    source: this.id,
    computation: () => (['Family', 'Sponsor'].includes(this.doc().header.issueTo ?? '') ? 'Proof' : 'Other'),
  });
  protected readonly canAttach = computed(() => {
    const h = this.doc().header;
    return h.status === 'Draft' && this.permissions.has(DOC_GATES[h.docType].attach);
  });

  protected async upload(file: File): Promise<void> {
    const { header, version } = this.doc();
    await this.run(this.api.uploadAttachment(header.docType, header.id, file, this.kind(), version), 'أُرفق الملف.');
    this.uploads.update((n) => n + 1);
  }

  protected remove(a: DocumentAttachment): Promise<void> {
    const { header, version } = this.doc();
    return this.run(this.api.removeAttachment(header.docType, header.id, a.id, version), 'أُزيل المرفق.');
  }

  private async run(call: Observable<unknown>, done: string): Promise<void> {
    if (this.busy()) return;
    const id = this.id();
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(call);
      this.toast.show(done, 'success');
    } catch (e) {
      if (id === this.id()) this.error.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر حفظ المرفق.');
    } finally {
      this.busy.set(false);
    }
    if (!this.destroyed.destroyed) this.changed.emit();
  }

  protected async download(a: DocumentAttachment): Promise<void> {
    const h = this.doc().header;
    this.busy.set(true);
    this.error.set(null);
    try {
      await downloadFile(this.http, this.api.attachmentUrl(h.docType, h.id, a.id), { fallbackName: a.originalName });
    } catch (e) {
      const parsed = await withParsedBlobError(e);
      this.error.set(parsed instanceof HttpErrorResponse ? this.errors.messageFor(parsed) : 'تعذّر تنزيل المرفق.');
    } finally {
      this.busy.set(false);
    }
  }
}
