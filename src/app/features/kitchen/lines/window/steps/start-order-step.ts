import { Component, computed, forwardRef, inject } from '@angular/core';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import { kitchenRaised } from '@data/kitchen/purchase-order-start';
import { AmsLoadError } from '@ui/load-state/load-state';
import { LineOrders } from '../line-orders';
import { LineState } from '../line-state';
import { LINE_STEP, LineStore, type LineStep } from '../line-store';

/** What an order can be only after it was confirmed. */
const CONFIRMED: readonly string[] = ['InProgress', 'PartiallyReceived', 'Received'];

@Component({
  selector: 'app-kitchen-start-order-step',
  imports: [AmsLoadError, LineOrders, LineState],
  providers: [{ provide: LINE_STEP, useExisting: forwardRef(() => StartOrderStep) }],
  template: `
    <app-kitchen-line-state [waits]="true" heading="أمر الشراء جاهز ولم يُؤكَّد" [text]="text()" />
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
    if (this.store.stillJoining()) return 'تُضاف أصناف البند إليه الآن، ثم يمكن تأكيده.';
    const order = this.store.order();
    if (!order) return 'تُستلم المواد بعد تأكيده.';
    if (this.store.mayStartOrder()) return 'أكِّده ليمكن استلام المواد.';
    if (!order.toKitchen) return 'يُسلَّم إلى مخزن ليس من مخازن المطبخ، ويؤكِّده من يدير أوامر شراء ذلك المخزن.';
    return kitchenRaised(order) ? 'يؤكِّده من يدير أوامر الشراء.' : 'كُتب يدويًا، ويؤكِّده من يدير أوامر الشراء.';
  });

  async run(): Promise<void> {
    const { id } = this.store.now().order!;
    await this.store.act(() => this.api.send(id), 'تأكَّد أمر الشراء.', 'أمر الشراء تأكَّد', {
      plain: `confirm ${id}`,
      reread: () => !!this.store.detail()?.materialRequests.some((r) => r.purchaseOrderId === id && CONFIRMED.includes(r.purchaseOrderStatus ?? '')),
    });
  }
}
