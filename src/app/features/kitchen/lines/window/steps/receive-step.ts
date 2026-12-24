import { Component, forwardRef, inject, viewChild } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { LineOrders } from '../line-orders';
import { LineShortList } from '../line-short-list';
import { LineState } from '../line-state';
import { LINE_STEP, LineStore, type LineStep } from '../line-store';

/** An order is on the way: what is coming, then what no order covers yet. «استلام» opens the order's own window. */
@Component({
  selector: 'app-kitchen-receive-step',
  imports: [AmsButton, LineOrders, LineShortList, LineState],
  providers: [{ provide: LINE_STEP, useExisting: forwardRef(() => ReceiveStep) }],
  template: `
    <app-kitchen-line-state [waits]="true" heading="المواد في الطريق" text="استلمها عند وصولها ليصبح البند جاهزًا للإنتاج." />
    <app-kitchen-line-orders />
    <app-kitchen-line-short-list [items]="store.onOrder()" [coming]="true" />
    @if (store.toBuy().length) {
      <section class="short" data-testid="line-still-short">
        <h3>لم يُطلب بعد</h3>
        <app-kitchen-line-short-list [items]="store.toBuy()" />
        @if (store.canBuy()) {
          <ams-button data-testid="line-buy-rest" (click)="store.buying.set(true)">شراء المواد</ams-button>
        }
      </section>
    }
  `,
  styles: `
    :host { display: grid; gap: var(--s3); }
    .short { display: grid; gap: var(--s2); justify-items: start; }
    .short app-kitchen-line-short-list { width: 100%; }
    h3 { margin: 0; font-size: var(--fs-body); }
  `,
})
export class ReceiveStep implements LineStep {
  protected readonly store = inject(LineStore);
  private readonly orders = viewChild.required(LineOrders);

  run(): void {
    this.orders().open(this.store.now().order!.id);
  }
}
