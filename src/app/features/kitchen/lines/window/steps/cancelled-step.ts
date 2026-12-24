import { Component, inject } from '@angular/core';
import { LineState } from '../line-state';
import { LineStore } from '../line-store';

@Component({
  selector: 'app-kitchen-cancelled-step',
  imports: [LineState],
  template: `<app-kitchen-line-state heading="أُلغي البند" [text]="store.line()?.closedReason ?? null" />`,
})
export class CancelledStep {
  protected readonly store = inject(LineStore);
}
