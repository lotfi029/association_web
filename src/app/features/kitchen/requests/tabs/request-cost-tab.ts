import { Component, computed, inject, input } from '@angular/core';
import { formatInstantCairo } from '@core/date/date';
import { money, number } from '@core/format/format';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { RequestCostSheet } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsPrintPage } from '@ui/print-page/print-page';
import { enumLabel } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';

/**
 * KD-5: «التكلفة» of a production request - the cost sheet: each item's used quantity and price (the request's own price,
 * else the invoice, else the stock value), each meal's cost and cost per serving. Live until the request closes, then frozen.
 * Printed on the letterhead through `ams-print-page`. Money is null without `Kitchen.Costing.View` (the page only shows the
 * tab to that holder).
 */
@Component({
  selector: 'app-kitchen-request-cost-tab',
  imports: [AmsButton, AmsCard, AmsPrintPage],
  template: `
    @if (res.error()) {
      <p class="note note--danger" role="status">تعذّر تحميل ورقة التكلفة. <button type="button" class="linklike" (click)="res.reload()">إعادة المحاولة</button></p>
    } @else if (sheet(); as s) {
      <ams-print-page [title]="'ورقة تكلفة ' + s.number" [subtitle]="status(s)" [signatures]="['مدير المطبخ', 'المدير المالي']">
        <p class="muted no-print">{{ status(s) }}</p>
        <div class="kpis">
          <div><span class="muted">المواد</span><strong>{{ s.materialsCost === null ? '—' : money(s.materialsCost) }}</strong></div>
          <div><span class="muted">تكاليف أخرى</span><strong data-testid="cost-other-total">{{ s.otherCostsTotal === null ? '—' : money(s.otherCostsTotal) }}</strong></div>
          <div><span class="muted">إجمالي التكلفة</span><strong>{{ s.totalCost === null ? '—' : money(s.totalCost) }}</strong></div>
          <div><span class="muted">الوجبات</span><strong dir="ltr">{{ number(s.totalServings) }}</strong></div>
          <div><span class="muted">تكلفة الوجبة</span><strong>{{ s.costPerServing === null ? '—' : money(s.costPerServing) }}</strong></div>
        </div>
        <ams-card heading="الوجبات">
          <div class="scroll">
            <table class="mini" data-testid="cost-meals">
              <thead><tr><th>الوجبة</th><th class="n">الوجبات المنتجة</th><th class="n">المواد</th><th class="n">تكاليف أخرى</th><th class="n">التكلفة</th><th class="n">تكلفة الوجبة</th></tr></thead>
              <tbody>
                @for (m of s.meals; track m.mealId) {
                  <tr>
                    <td>{{ m.mealNameAr ?? '—' }}</td>
                    <td class="n" dir="ltr">{{ number(m.servings) }}</td>
                    <td class="n">{{ m.materialsCost === null ? '—' : money(m.materialsCost) }}</td>
                    <td class="n">{{ m.otherCost === null ? '—' : money(m.otherCost) }}</td>
                    <td class="n">{{ m.cost === null ? '—' : money(m.cost) }}</td>
                    <td class="n">{{ m.costPerServing === null ? '—' : money(m.costPerServing) }}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="6" class="muted">لا وجبات منتجة بعد.</td></tr>
                }
              </tbody>
            </table>
          </div>
        </ams-card>
        <ams-card heading="المواد المستخدمة">
          <div class="scroll">
            <table class="mini" data-testid="cost-items">
              <thead>
                <tr><th>الصنف</th><th class="n">الكمية المستخدمة</th><th class="n">سعر الوحدة</th><th>مصدر السعر</th><th class="n">القيمة</th><th class="n">قيمة المخزون</th></tr>
              </thead>
              <tbody>
                @for (i of s.items; track i.itemId) {
                  <tr>
                    <td>{{ i.itemNameAr ?? '—' }}</td>
                    <td class="n" dir="ltr">{{ number(i.qtyUsed) }}</td>
                    <td class="n">{{ i.unitPrice === null ? '—' : money(i.unitPrice) }}</td>
                    <td>{{ source(i.priceSource) }}</td>
                    <td class="n">{{ i.value === null ? '—' : money(i.value) }}</td>
                    <td class="n">{{ i.stockValue === null ? '—' : money(i.stockValue) }}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="6" class="muted">لم تُستخدم مواد بعد.</td></tr>
                }
              </tbody>
            </table>
          </div>
        </ams-card>
      </ams-print-page>
      <div class="doc-actions no-print">
        <ams-button variant="secondary" data-testid="cost-print" (click)="print()">طباعة ورقة التكلفة</ams-button>
      </div>
    } @else {
      <div class="loading">جارٍ التحميل…</div>
    }
  `,
  styleUrl: '../../lines/kitchen-page.scss',
  styles: `
    .scroll { overflow-x: auto; position: relative; }
    .kpis { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: var(--s3); margin-bottom: var(--s3); }
    .kpis > div { display: flex; flex-direction: column; gap: var(--s1); padding: var(--s3); border: 1px solid var(--border); border-radius: var(--r-sm); }
    @media (max-width: 1100px) { .kpis { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
    @media (max-width: 760px) { .kpis { grid-template-columns: 1fr; } }
  `,
})
export class RequestCostTab {
  private readonly api = inject(KitchenProductionApiService);
  protected readonly money = money;
  protected readonly number = number;

  readonly requestId = input.required<string>();
  readonly version = input(0);

  protected readonly res = safeRxResource({
    params: () => ({ id: this.requestId(), v: this.version() }),
    stream: ({ params }) => this.api.requestCostSheet(params.id),
  });
  protected readonly sheet = computed<RequestCostSheet | null>(() => (this.res.hasValue() ? (this.res.value() ?? null) : null));

  protected status(s: RequestCostSheet): string {
    return s.isFrozen && s.frozenAtUtc ? `نهائية - أُغلقت في ${formatInstantCairo(s.frozenAtUtc)}` : 'مبدئية - تتغير حتى يُغلق الطلب';
  }
  protected source(s: string): string {
    return enumLabel('kitchenPriceSource', s);
  }
  protected print(): void {
    window.print();
  }
}
