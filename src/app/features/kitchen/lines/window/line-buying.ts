import { Component, computed, inject } from '@angular/core';
import { LinePurchaseOrderDialog, type PurchaseLineChoice } from '../line-purchase-order-dialog';
import { LineStore } from './line-store';

/** Buying for the line, open while `LineStore.buying`: from the buy step, the receive step and «المزيد» of a ready line. */
@Component({
  selector: 'app-kitchen-line-buying',
  imports: [LinePurchaseOrderDialog],
  template: `<app-kitchen-line-purchase-order-dialog [(open)]="store.buying" [lines]="lines()" [preselect]="ids()" (done)="store.reload()" />`,
})
export class LineBuying {
  protected readonly store = inject(LineStore);
  protected readonly lines = computed<readonly PurchaseLineChoice[]>(() => {
    const l = this.store.line();
    return l ? [{ id: l.id, label: this.store.name(), hint: null, warehouseId: l.warehouseId, warehouseNameAr: l.warehouseNameAr, fundId: l.fundId }] : [];
  });
  protected readonly ids = computed(() => this.lines().map((l) => l.id));
}
