import { Component, computed, forwardRef, inject, viewChild } from '@angular/core';
import { money, number } from '@core/format/format';
import { PurchaseReceipts } from '@data/kitchen/purchase-receipts';
import { AmsButton } from '@ui/button/button';
import { AmsLoadError } from '@ui/load-state/load-state';
import { AmsReceiveRows } from '@ui/receive-rows/receive-rows';
import { formatDateOnly } from '@util/date';
import { LineOrders } from '../line-orders';
import { LineShortList } from '../line-short-list';
import { LineState } from '../line-state';
import { LINE_STEP, LineStore, type LineStep } from '../line-store';

/** An order is on the way: its rows to receive, then what no order covers yet. Who may not receive sees what is coming. */
@Component({
  selector: 'app-kitchen-receive-step',
  imports: [AmsButton, AmsLoadError, AmsReceiveRows, LineOrders, LineShortList, LineState],
  providers: [{ provide: LINE_STEP, useExisting: forwardRef(() => ReceiveStep) }],
  template: `
    <app-kitchen-line-state [waits]="true" [heading]="heading()" [text]="text()" />
    <app-kitchen-line-orders />
    @if (store.orderFailed()) {
      <ams-load-error [compact]="true" message="تعذّر تحميل أمر الشراء." (retried)="store.reload()" />
    } @else if (receivable()) {
      @if (store.order()!.kitchenLineId !== store.id()) {
        <p>يظهر الأمر كاملًا، وقد يكون فيه ما يخص بنودًا أخرى.</p>
      }
      <ams-receive-rows [rows]="rows()" [number]="number" [money]="money" [disabled]="store.settling()" />
    } @else {
      <app-kitchen-line-short-list [items]="store.onOrder()" [coming]="true" />
    }
    @if (store.toBuy().length) {
      <section class="short" data-testid="line-still-short">
        <h3>لم يُطلب بعد</h3>
        <app-kitchen-line-short-list [items]="store.toBuy()" />
        @if (store.canBuy()) {
          <ams-button data-testid="line-buy-rest" [disabled]="store.settling()" (click)="store.buying.set(true)">شراء المواد</ams-button>
        }
      </section>
    }
  `,
  styles: `
    :host { display: grid; gap: var(--s3); }
    .short { display: grid; gap: var(--s2); justify-items: start; }
    .short app-kitchen-line-short-list { width: 100%; }
    h3 { margin: 0; font-size: var(--fs-body); }
    p { margin: 0; font-size: var(--fs-sm); color: var(--text-2); }
  `,
})
export class ReceiveStep implements LineStep {
  protected readonly store = inject(LineStore);
  private readonly receipts = inject(PurchaseReceipts);
  private readonly part = viewChild(AmsReceiveRows);
  protected readonly number = number;
  protected readonly money = money;
  readonly filled = true;

  protected readonly receivable = computed(() => !!this.store.order()?.toKitchen);
  protected readonly rows = computed(() => this.receipts.rows(this.store.order()?.lines ?? []));
  protected readonly heading = computed(() => {
    const order = this.store.order();
    // With no supplier the order is recorded under «الجمعية».
    return order ? `في الطريق من ${order.supplierNameAr ?? 'الجمعية'}` : 'المواد في الطريق';
  });
  protected readonly text = computed(() => {
    if (!this.receivable()) return 'يصبح البند جاهزًا للإنتاج بعد استلامها.';
    const due = this.store.order()!.requestedDeliveryDate;
    return `${due ? `الموعد المطلوب ${formatDateOnly(due)}. ` : ''}اكتب ما وصل فعلًا وسعره في الفاتورة. ما لم يصل يبقى مفتوحًا في الأمر.`;
  });

  async run(): Promise<void> {
    const [order, part] = [this.store.order(), this.part()];
    const entry = part?.read();
    if (!order || !part || !entry) return this.store.refusedHere();
    const received = (o: typeof order) => o.lines.reduce((sum, l) => sum + l.receivedQuantity, 0);
    await this.store.act(() => this.receipts.send(order.id, entry), (receipt) => this.receipts.doneText(receipt), 'الاستلام سُجّل', {
      done: () => part.reset(),
      reread: () => {
        const now = this.store.order();
        if (now?.id === order.id && received(now) > received(order)) part.reset();
      },
    });
  }
}
