import { Component, computed, inject } from '@angular/core';
import { money } from '@core/format/format';
import { AmsCard } from '@ui/card/card';
import { AmsPill } from '@ui/pill/pill';
import { AmsTableCards } from '@ui/table/table-cards';
import { LineOtherCostRows } from './line-other-cost-rows';
import { LineStore } from './line-store';

/** The cost parts the API sends. */
const PART: Readonly<Record<string, string>> = { Recipe: 'مواد الوصفة', Extras: 'المواد الإضافية', Other: 'تكاليف أخرى' };

/** «التكلفة»: rendered only for a caller who may see costs (`LineStore.tabs`). */
@Component({
  selector: 'app-kitchen-line-cost-pane',
  imports: [AmsTableCards, AmsCard, AmsPill, LineOtherCostRows],
  template: `
    @let cost = store.card()!.cost;
    <ams-card heading="تكلفة الوجبة">
      <dl class="sums" data-testid="line-cost-block">
        @for (s of sums(); track s.label) {
          <dt [class.sums__total]="s.total">
            {{ s.label }}
            @if (s.total && !produced()) {
              <ams-pill variant="neutral">تقديري</ams-pill>
            }
          </dt>
          <dd [class.sums__total]="s.total">{{ money(s.value) }}</dd>
        }
      </dl>

      <!-- Each part estimated (approval day), current (planned quantities at today's prices) and actual. -->
      <div class="scroll costcompare">
        <table amsCards class="mini" data-testid="line-cost">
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
              <td class="n">{{ produced() ? money(cost.totalCost) : '—' }}</td>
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
    <app-kitchen-line-other-cost-rows />
  `,
  styleUrl: '../kitchen-page.scss',
  styles: `
    .sums { display: grid; grid-template-columns: minmax(0, 1fr) auto; margin: 0; }
    .sums dt, .sums dd { margin: 0; padding-block: var(--s2); border-block-end: 1px solid var(--border); }
    .sums .sums__total { font-weight: 700; }
  `,
})
export class CostTab {
  protected readonly store = inject(LineStore);
  protected readonly money = money;
  protected readonly PART = PART;

  protected readonly produced = computed(() => (this.store.card()?.producedServings ?? 0) > 0);
  /** Until something is produced the materials and the total are the estimate: the API's `totalCost` then holds the other
   * costs alone. The waste is the API's own figure and is in no total. */
  protected readonly sums = computed(() => {
    const cost = this.store.card()!.cost;
    const made = this.produced();
    const extras = made ? null : (cost.parts?.find((p) => p.part === 'Extras')?.estimated ?? null);
    return [
      { label: 'المواد', value: made ? cost.actualCost : cost.estCost, total: false },
      ...(extras === null ? [] : [{ label: PART['Extras'], value: extras, total: false }]),
      { label: 'هدر المواد (خارج الإجمالي)', value: cost.wasteCost, total: false },
      { label: PART['Other'], value: cost.otherCost, total: false },
      { label: 'الإجمالي', value: made ? cost.totalCost : cost.estTotalCost, total: true },
      { label: 'تكلفة الوجبة', value: this.store.mealCost(), total: true },
    ];
  });
}
