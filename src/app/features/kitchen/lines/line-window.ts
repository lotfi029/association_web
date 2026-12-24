import { Component, input, output } from '@angular/core';
import { KitchenRecordWindow } from '../shared/kitchen-record-window';
import { ProductionLinePage } from './production-line-page';

/** One production line in its window, as the lines list opens it, for a page outside the kitchen lists (a report's row). */
@Component({
  selector: 'app-kitchen-line-window',
  imports: [KitchenRecordWindow, ProductionLinePage],
  template: `
    <app-kitchen-record-window [recordId]="lineId()" title="بند الإنتاج" route="/kitchen/lines" (closed)="closed.emit()">
      @if (lineId(); as id) {
        <app-kitchen-production-line-page [recordId]="id" (left)="closed.emit()" />
      }
    </app-kitchen-record-window>
  `,
})
export class KitchenLineWindow {
  readonly lineId = input<string | null>(null);
  readonly closed = output<void>();
}
