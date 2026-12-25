import { Component, computed, forwardRef, inject } from '@angular/core';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import { AmsLoadError } from '@ui/load-state/load-state';
import { LineOrders } from '../line-orders';
import { LineState } from '../line-state';
import { LINE_STEP, LineStore, type LineStep } from '../line-store';

@Component({
  selector: 'app-kitchen-start-order-step',
  imports: [AmsLoadError, LineOrders, LineState],
  providers: [{ provide: LINE_STEP, useExisting: forwardRef(() => StartOrderStep) }],
  template: `
    <app-kitchen-line-state [waits]="true" heading="أمر الشراء جاهز ولم يبدأ" [text]="text()" />
    @if (store.orderFailed()) {
      <ams-load-error [compact]="true" message="تعذّر تحميل أمر الشراء." (retried)="store.reload()" />
    }
    <app-kitchen-line-orders />
  `,
  styles: `:host { display: grid; gap: var(--s3); }`,
})
export class StartOrderStep implements LineStep {
  protected readonly store = inject(LineStore);
  private readonly api = inject(PurchaseOrdersApiService);
  protected readonly text = computed(() => {
    if (this.store.stillJoining()) return 'تُضاف أصناف البند إليه الآن، ثم يمكن بدء تنفيذه.';
    if (this.store.order() && !this.store.mayStartOrder()) return 'كُتب يدويًا، ويبدأ تنفيذه من يدير أوامر الشراء.';
    return this.store.order() ? 'ابدأ تنفيذه ليمكن استلام المواد.' : 'تُستلم المواد بعد بدء تنفيذه.';
  });

  async run(): Promise<void> {
    await this.store.act(() => this.api.send(this.store.now().order!.id), 'بدأ تنفيذ أمر الشراء.');
  }
}
