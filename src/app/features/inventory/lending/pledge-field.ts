import { Component, input, output } from '@angular/core';
import { AmsFileDrop } from '@ui/file-drop/file-drop';

const FILES = ['.pdf', '.jpg', '.jpeg', '.png'];

/** The signed pledge of a loan (association_docs#244): whether it is needed before the hand-over, and the file. A phone offers its camera here. */
@Component({
  selector: 'app-pledge-field',
  imports: [AmsFileDrop],
  template: `
    @if (attached()) {
      <p>الإقرار الموقّع مرفق.</p>
    } @else {
      <h3>الإقرار الموقّع</h3>
      <p>{{ required() ? 'مطلوب قبل التسليم.' : 'اختياري.' }}</p>
      <ams-file-drop label="اختر الملف أو صوّره" [allowedExtensions]="files" [disabled]="disabled()" (fileSelected)="picked.emit($event)" (cleared)="picked.emit(null)" />
      @if (error(); as said) {
        <p class="refusal" role="alert">{{ said }}</p>
      }
    }
  `,
  styles: `
    :host { display: grid; gap: var(--s2); min-width: 0; }
    h3, p { margin: 0; }
    h3 { color: var(--heading); font-size: var(--fs-body); font-weight: 700; }
    p { color: var(--text-2); font-size: var(--fs-sm); }
    .refusal { color: var(--danger); }
  `,
})
export class PledgeField {
  readonly required = input(false);
  /** The loan has one already. */
  readonly attached = input(false);
  readonly disabled = input(false);
  readonly error = input<string | null>(null);
  /** The file chosen, or `null` when it was taken away. */
  readonly picked = output<File | null>();
  protected readonly files = FILES;
}
