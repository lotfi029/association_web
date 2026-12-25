import { Component, computed, inject } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { LineState } from '../line-state';
import { LineStore } from '../line-store';

/** The API is finishing what was asked: the order is being made, or what was received is on its way to the line. The store
 * looks again by itself for a while; after that there is the button. */
@Component({
  selector: 'app-kitchen-ordering-step',
  imports: [AmsButton, LineState],
  template: `
    <app-kitchen-line-state [waits]="true" [heading]="arrived() ? 'وصلت المواد' : 'يُنشأ أمر الشراء الآن'" [text]="arrived() ? 'تُضاف إلى البند بعد لحظات.' : 'يظهر هنا بعد لحظات.'" />
    <ams-button data-testid="line-look-again" (click)="store.reload()">تحديث</ams-button>
  `,
  styles: `:host { display: grid; gap: var(--s3); justify-items: start; } app-kitchen-line-state { width: 100%; }`,
})
export class OrderingStep {
  protected readonly store = inject(LineStore);
  protected readonly arrived = computed(() => this.store.now().order?.state === 'arrived');
}
