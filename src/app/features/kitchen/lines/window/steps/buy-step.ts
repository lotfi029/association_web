import { Component, computed, forwardRef, inject, viewChild } from '@angular/core';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsLoadError } from '@ui/load-state/load-state';
import { countAr } from '@util/date';
import { KitchenPurchaseRows, type PurchaseFill, type PurchaseTarget } from '../../purchase-rows';
import { LineShortList } from '../line-short-list';
import { LineState } from '../line-state';
import { LINE_STEP, LineStore, type LineStep } from '../line-store';

/** What to buy, filled in: the step of a short line with nothing ordered, and in another step's place while
 * `LineStore.buyingMore` («المزيد», or what an order on the way leaves short). */
@Component({
  selector: 'app-kitchen-buy-step',
  imports: [AmsButton, AmsLoadError, KitchenPurchaseRows, LineShortList, LineState],
  providers: [{ provide: LINE_STEP, useExisting: forwardRef(() => BuyStep) }],
  template: `
    <app-kitchen-line-state [waits]="store.toBuy().length > 0" [heading]="heading()" [text]="text()" />
    @if (store.needsFailed()) {
      <ams-load-error [compact]="true" message="تعذّر حساب ما ينقص البند." (retried)="store.reload()" />
    } @else if (store.canBuy()) {
      <app-kitchen-purchase-rows [items]="fills()" [target]="target()" [loading]="store.needsLoading()" [disabled]="store.settling()" />
    } @else {
      <app-kitchen-line-short-list [items]="store.toBuy()" />
    }
    @if (store.buyingMore()) {
      <div>
        <ams-button data-testid="line-buying-back" [disabled]="store.busy()" (click)="store.buying.set(false)">رجوع بلا شراء</ams-button>
      </div>
    }
  `,
  styles: `:host { display: grid; gap: var(--s3); }`,
})
export class BuyStep implements LineStep {
  protected readonly store = inject(LineStore);
  private readonly api = inject(KitchenProductionApiService);
  private readonly rows = viewChild(KitchenPurchaseRows);
  readonly filled = true;

  protected readonly heading = computed(() => {
    const n = this.store.toBuy().length;
    if (n) return `ينقص ${countAr(n, 'صنف واحد', 'صنفان', 'أصناف', 'صنفًا')}`;
    return this.store.buyingMore() ? 'شراء مواد للبند' : 'البند بانتظار المواد';
  });
  protected readonly text = computed(() => {
    if (!this.store.canBuy()) return 'يصبح البند جاهزًا للإنتاج بعد شراء ما ينقص واستلامه.';
    if (!this.store.toBuy().length) return null;
    return this.store.seesCost() ? 'الكميات والأسعار مملوءة. عدّلها إن لزم.' : 'الكميات مملوءة. عدّلها إن لزم.';
  });
  protected readonly fills = computed<readonly PurchaseFill[]>(() =>
    this.store.toBuy().map((i) => ({ itemId: i.itemId, nameAr: i.itemNameAr ?? '—', quantity: i.toBuy, unitPrice: i.unitPrice, lineId: this.store.id() })),
  );
  protected readonly target = computed<PurchaseTarget>(() => {
    const l = this.store.line();
    return { lineId: this.store.id(), warehouseId: l?.warehouseId ?? null, warehouseNameAr: l?.warehouseNameAr ?? null, fundId: l?.fundId ?? null };
  });

  label(): string | null {
    return this.rows()?.draft() ? 'إضافة إلى أمر الشراء' : null;
  }

  async run(): Promise<void> {
    const entry = this.rows()?.read();
    if (!entry) return this.store.refusedHere();
    const draft = this.rows()!.draft();
    const requests = () => this.store.detail()?.materialRequests ?? [];
    const known = new Set(requests().map((r) => r.id));
    await this.store.act(
      () => this.api.createLinePurchaseOrder(this.store.id()!, { lineIds: null, destinationWarehouseId: null, ...entry }),
      draft ? 'أُضيفت المواد إلى أمر الشراء.' : 'أُنشئ أمر الشراء ليبدأ تنفيذه.',
      draft ? 'طلب المواد أُضيف إلى أمر الشراء' : 'أمر الشراء أُنشئ',
      {
        done: (result) => {
          if (draft && result.appended) this.store.itemsSentTo(draft.id, result.lines.reduce((sum, l) => sum + l.quantity, draft.orderedQuantity));
          this.store.buying.set(false);
        },
        // The API writes the line's request together with the purchase: a new one means that the purchase was made.
        reread: () => {
          const made = requests().find((r) => !known.has(r.id) && !!r.purchaseOrderId && (!draft || r.purchaseOrderId === draft.id));
          if (!made) return;
          if (draft) this.store.itemsSentTo(draft.id, made.lines.reduce((sum, l) => sum + l.purchaseQty, draft.orderedQuantity));
          this.store.buying.set(false);
        },
      },
    );
  }
}
