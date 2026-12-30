import { Component, inject, linkedSignal, output, viewChild } from '@angular/core';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { KitchenDeleteDialog } from '../../shared/kitchen-delete-dialog';
import { LineStore } from './line-store';

/** The two windows that open on top of a line: cancel asks for a reason, delete shows what it undoes. */
@Component({
  selector: 'app-kitchen-line-on-top',
  imports: [AmsReasonDialog, KitchenDeleteDialog],
  template: `
    <ams-reason-dialog
      [(open)]="cancelOpen"
      title="إلغاء البند"
      description="تُلغى معه طلبات المواد التي لم يبدأ تنفيذها؛ ما يصل بعدها يذهب لمخزن المطبخ."
      confirmLabel="إلغاء البند"
      (confirmed)="cancel($event)"
    />
    <app-kitchen-delete-dialog kind="line" [id]="store.id()" label="بند الإنتاج" (deleted)="deleted.emit()" />
  `,
})
export class LineOnTop {
  protected readonly store = inject(LineStore);
  private readonly api = inject(KitchenProductionApiService);
  private readonly deleteDialog = viewChild.required(KitchenDeleteDialog);
  readonly deleted = output<void>();
  /** Asked about one line: another one on screen takes the question away. */
  protected readonly cancelOpen = linkedSignal({ source: this.store.id, computation: () => false });

  askCancel(): void {
    this.cancelOpen.set(true);
  }
  askDelete(): void {
    void this.deleteDialog().start();
  }

  /** «الآن» says how it went: cancelled, or the server's refusal. */
  protected cancel(reason: string): void {
    this.store.goTo('now');
    void this.store.act(() => this.api.cancelLine(this.store.id()!, { reason }), 'أُلغي البند.', 'البند أُلغي', {
      plain: 'cancel',
      reread: () => this.store.status() === 'Cancelled',
    });
  }
}
