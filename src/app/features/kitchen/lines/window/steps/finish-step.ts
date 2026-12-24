import { Component, forwardRef, inject, signal } from '@angular/core';
import { RunConfirmDialog } from '../../run-confirm-dialog';
import { LineState } from '../line-state';
import { LINE_STEP, LineStore, type LineStep } from '../line-store';

@Component({
  selector: 'app-kitchen-finish-step',
  imports: [LineState, RunConfirmDialog],
  providers: [{ provide: LINE_STEP, useExisting: forwardRef(() => FinishStep) }],
  template: `
    <app-kitchen-line-state heading="الإنتاج جارٍ" text="عند الانتهاء سجّل ما أُنتج وما استُهلك. الكميات مملوءة كما خُطط لها." />
    <app-kitchen-run-confirm-dialog [(open)]="open" [lineId]="store.id()!" (confirmed)="store.reload()" />
  `,
})
export class FinishStep implements LineStep {
  protected readonly store = inject(LineStore);
  protected readonly open = signal(false);

  run(): void {
    this.open.set(true);
  }
}
