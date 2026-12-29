import { Component, computed, inject, linkedSignal } from '@angular/core';
import { PermissionService } from '@core/permissions/permission.service';
import { AmsButton } from '@ui/button/button';
import { AmsField } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { ATTACHMENT_KINDS, attachmentKindText, DOC_GATES } from '../shared/document-rules';
import { DocumentAttachments } from '../window/document-attachments';
import { DraftStore } from './draft-store';

/** The papers of a document that is typed: they wait here until it is saved. Those of a saved draft are its own (`document-attachments`). */
@Component({
  selector: 'app-draft-files',
  imports: [AmsButton, AmsField, AmsFileDrop, DocumentAttachments],
  template: `
    @if (mayAttach() && (store.files().length || !store.doc())) {
      <section class="block" aria-label="المرفقات" data-testid="draft-files">
        <h2 class="section-h">{{ toFamily() ? 'إثبات الاستلام والمرفقات' : 'المرفقات (اختياري)' }}</h2>
        @for (f of store.files(); track f.file; let i = $index) {
          <div class="file">
            <span><strong>{{ kindText(f.kind) }}</strong> · <bdi>{{ f.file.name }}</bdi></span>
            <span class="file__buttons"><ams-button variant="ghost" [disabled]="store.busy()" (click)="drop(i)">إزالة المرفق</ams-button></span>
          </div>
        }
        <ams-field label="نوع المرفق" kind="select" [options]="kinds" [value]="kind()" (valueChange)="kind.set($event || 'Other')" />
        <!-- A new box after each file: the one before still shows the file it took. -->
        @for (n of [store.files().length]; track n) {
          <ams-file-drop label="أرفق ملفًا: صوّره أو اختره" [disabled]="store.busy()" (fileSelected)="hold($event)" />
        }
      </section>
    }
    @if (store.doc(); as d) {
      <app-document-attachments [doc]="d" (changed)="store.readFiles()" />
    }
  `,
  styleUrl: '../window/document-parts.scss',
})
export class DraftFiles {
  protected readonly store = inject(DraftStore);
  private readonly permissions = inject(PermissionService);

  protected readonly kinds = ATTACHMENT_KINDS;
  protected readonly kindText = attachmentKindText;
  protected readonly mayAttach = computed(() => this.permissions.has(DOC_GATES[this.store.type()].attach));
  protected readonly toFamily = computed(() => this.store.header().issueTo === 'Family');
  /** An issue to a family asks for the proof that it was received. */
  protected readonly kind = linkedSignal(() => (this.toFamily() ? 'Proof' : 'Other'));

  protected hold(file: File): void {
    this.store.files.update((all) => [...all, { file, kind: this.kind() }]);
  }
  protected drop(index: number): void {
    this.store.files.update((all) => all.filter((_, i) => i !== index));
  }
}
