import { Component, computed, effect, inject, input, model, output, untracked } from '@angular/core';
import type { DocType } from '@data/inventory/models/document.model';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { DOC_META } from '../shared/document-rules';
import { DraftFields } from './draft-fields';
import { DraftStore } from './draft-store';

/**
 * «مستند جديد» (association_docs#238): a receipt, an issue, a transfer or an opening balance is typed and finished in this one window.
 * What each balance becomes shows as it is typed, before the button that finishes it.
 */
@Component({
  selector: 'app-draft-window',
  imports: [AmsQuickCreate, DraftFields],
  providers: [DraftStore],
  template: `
    <ams-quick-create
      [(open)]="open"
      [title]="title()"
      formKey="stock-document"
      testId="draft-window"
      saveLabel="حفظ كمسودة"
      [secondLabel]="store.mayFinish() ? store.verb() : null"
      [secondDisabled]="store.waiting()"
      [showMore]="false"
      [fullOnPhone]="true"
      [busy]="store.busy()"
      [dirty]="store.unsaved()"
      (saved)="keep()"
      (second)="finish()"
      (closed)="left()"
    >
      <app-draft-fields />
    </ams-quick-create>
  `,
})
export class DraftWindow {
  protected readonly store = inject(DraftStore);

  readonly open = model(false);
  readonly type = input<DocType | null>(null);
  /** The document is saved, and finished when that was pressed: it is to open. */
  readonly done = output<string>();
  /** Closed with a draft left behind: the list is to read itself again. */
  readonly kept = output<void>();

  protected readonly title = computed(() => `${DOC_META[this.type() ?? 'PurchaseReceipt'].title} جديد`);

  constructor() {
    effect(() => {
      const type = this.type();
      if (this.open() && type) untracked(() => this.store.start(type));
    });
  }

  protected async keep(): Promise<void> {
    this.leave(await this.store.keep());
  }
  protected async finish(): Promise<void> {
    this.leave(await this.store.finish());
  }
  /** Closed after its finishing was refused: the draft it saved is there. */
  protected left(): void {
    if (this.store.doc()) this.kept.emit();
  }
  private leave(id: string | null): void {
    if (!id) return;
    this.open.set(false);
    this.done.emit(id);
  }
}
