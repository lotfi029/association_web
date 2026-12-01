import { Component, effect, input, model, output, signal } from '@angular/core';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { todayCairo } from '@util/date';

export interface SpnEndInput {
  readonly on: string;
  readonly reason: string;
}

/** SPN: «إنهاء» with a date (today or later - what has passed stays as it was) and a reason. */
@Component({
  selector: 'app-spn-end-dialog',
  imports: [AmsDialog, AmsField],
  template: `
    <ams-dialog [(open)]="open" [title]="title()" [saveLabel]="confirmLabel()" [busy]="busy()" [danger]="true" (saved)="save()" [testId]="testId()">
      @if (description()) {
        <p class="muted">{{ description() }}</p>
      }
      <ams-field kind="date" label="التاريخ" [minDate]="today" [(value)]="on" [error]="onError()" />
      <ams-field kind="textarea" label="السبب" [(value)]="reason" [error]="reasonError()" />
    </ams-dialog>
  `,
  styleUrl: './spn.scss',
})
export class SpnEndDialog {
  readonly open = model(false);
  readonly title = input('إنهاء');
  readonly description = input('');
  readonly confirmLabel = input('إنهاء');
  readonly busy = input(false);
  readonly testId = input<string | null>(null);
  readonly confirmed = output<SpnEndInput>();

  protected readonly today = todayCairo();
  protected readonly on = signal<string | null>(this.today);
  protected readonly reason = signal<string | null>('');
  protected readonly onError = signal('');
  protected readonly reasonError = signal('');

  constructor() {
    effect(() => {
      if (this.open()) {
        this.on.set(todayCairo());
        this.reason.set('');
        this.onError.set('');
        this.reasonError.set('');
      }
    });
  }

  protected save(): void {
    const on = this.on();
    const reason = (this.reason() ?? '').trim();
    this.onError.set(!on ? 'اختر التاريخ.' : on < this.today ? 'لا يكون التاريخ قبل اليوم.' : '');
    this.reasonError.set(reason.length < 3 ? 'اكتب السبب (3 أحرف على الأقل).' : '');
    if (this.onError() || this.reasonError() || !on) return;
    this.confirmed.emit({ on, reason });
  }
}
