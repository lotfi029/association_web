import { Component, forwardRef, inject } from '@angular/core';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import { LineOrders } from '../line-orders';
import { LineState } from '../line-state';
import { LINE_STEP, LineStore, type LineStep } from '../line-store';

@Component({
  selector: 'app-kitchen-start-order-step',
  imports: [LineOrders, LineState],
  providers: [{ provide: LINE_STEP, useExisting: forwardRef(() => StartOrderStep) }],
  template: `
    <app-kitchen-line-state [waits]="true" heading="أمر الشراء جاهز ولم يبدأ" text="ابدأ تنفيذه ليمكن استلام المواد." />
    <app-kitchen-line-orders />
  `,
  styles: `:host { display: grid; gap: var(--s3); }`,
})
export class StartOrderStep implements LineStep {
  private readonly store = inject(LineStore);
  private readonly api = inject(PurchaseOrdersApiService);

  async run(): Promise<void> {
    await this.store.act(() => this.api.send(this.store.now().order!.id), 'بدأ تنفيذ أمر الشراء.');
  }
}
