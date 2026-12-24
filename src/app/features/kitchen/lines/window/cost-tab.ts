import { Component, inject } from '@angular/core';
import { money } from '@core/format/format';
import { AmsCard } from '@ui/card/card';
import { AmsPill } from '@ui/pill/pill';
import { LineOtherCosts } from '../line-other-costs';
import { LineStore } from './line-store';

/** The cost parts the API sends. */
const PART: Readonly<Record<string, string>> = { Recipe: 'مواد الوصفة', Extras: 'المواد الإضافية', Other: 'تكاليف أخرى' };

/** «التكلفة»: rendered only for a caller who may see costs (`LineStore.tabs`). */
@Component({
  selector: 'app-kitchen-line-cost-pane',
  imports: [AmsCard, AmsPill, LineOtherCosts],
  template: `
    @let cost = store.card()!.cost;
    <ams-card heading="تكلفة الوجبة">
      <div class="costblock" data-testid="line-cost-block">
        <div><span class="muted">المواد</span><b>{{ money(cost.actualCost ?? cost.estCost) }}</b></div>
        <div><span class="muted">تكاليف أخرى</span><b>{{ money(cost.otherCost) }}</b></div>
        <div><span class="muted">الإجمالي</span><b>{{ money(cost.totalCost) }}</b></div>
        <div>
          <span class="muted">للوجبة</span>
          <b>{{ money(cost.totalPerServing) }}</b>
          @if (cost.perServingEstimated) {
            <ams-pill variant="neutral">تقديري</ams-pill>
          }
        </div>
      </div>

      <!-- Each part estimated (approval day), current (planned quantities at today's prices) and actual. -->
      <div class="scroll costcompare">
        <table class="mini" data-testid="line-cost">
          <thead>
            <tr>
              <th></th>
              <th class="n">التقديرية (عند الاعتماد)</th>
              <th class="n">الحالية (بأسعار اليوم)</th>
              <th class="n">الفعلية</th>
            </tr>
          </thead>
          <tbody>
            @for (p of cost.parts ?? []; track p.part) {
              <tr [attr.data-testid]="'line-cost-part-' + p.part">
                <th scope="row">{{ PART[p.part] ?? 'أخرى' }}</th>
                <td class="n">{{ money(p.estimated) }}</td>
                <td class="n">{{ money(p.current) }}</td>
                <td class="n">{{ money(p.actual) }}</td>
              </tr>
            }
            <tr class="costcompare__total">
              <th scope="row">الإجمالي</th>
              <td class="n">{{ money(cost.estTotalCost) }}</td>
              <td class="n">{{ money(cost.currentCost) }}</td>
              <td class="n">{{ cost.actualCost === null ? '—' : money(cost.totalCost) }}</td>
            </tr>
            <tr>
              <th scope="row">للحصة</th>
              <td class="n">{{ money(cost.estTotalPerServing) }}</td>
              <td class="n">{{ money(cost.currentPerServing) }}</td>
              <td class="n">{{ money(cost.actualTotalPerServing) }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <details class="costdetails" data-testid="line-cost-details">
        <summary>التفاصيل</summary>
        <dl class="deflist">
          <dt>تكلفة الهدر</dt>
          <dd>{{ money(cost.wasteCost) }}</dd>
          <dt>الإضافات على الوجبة</dt>
          <dd>{{ money(cost.extrasCost) }}</dd>
          <dt>إضافات على المصروفات العامة</dt>
          <dd>{{ money(cost.overheadExtras) }}</dd>
          <dt>فاقد النقل</dt>
          <dd>{{ money(cost.transitLossValue) }}</dd>
          <dt>الفرق (للحصة)</dt>
          <dd>{{ money(cost.variance) }}</dd>
        </dl>
      </details>
    </ams-card>
    <app-kitchen-line-other-costs [lineId]="store.id()!" [cancelled]="store.status() === 'Cancelled'" [version]="store.version()" (changed)="store.reload()" />
  `,
  styleUrl: '../kitchen-page.scss',
})
export class CostTab {
  protected readonly store = inject(LineStore);
  protected readonly money = money;
  protected readonly PART = PART;
}
