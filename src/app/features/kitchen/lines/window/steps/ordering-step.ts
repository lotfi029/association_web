import { Component, inject } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { LineState } from '../line-state';
import { LineStore } from '../line-store';

/** The order was asked for and the store has not made it yet: there is only looking again. */
@Component({
  selector: 'app-kitchen-ordering-step',
  imports: [AmsButton, LineState],
  template: `
    <app-kitchen-line-state [waits]="true" heading="يُنشأ أمر الشراء الآن" text="يظهر هنا بعد لحظات." />
    <ams-button data-testid="line-look-again" (click)="store.reload()">تحديث</ams-button>
  `,
  styles: `:host { display: grid; gap: var(--s3); justify-items: start; } app-kitchen-line-state { width: 100%; }`,
})
export class OrderingStep {
  protected readonly store = inject(LineStore);
}
