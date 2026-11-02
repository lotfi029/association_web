import { Component, input } from '@angular/core';
import { money } from '@core/format/format';
import type { FamilyTotals } from '@data/reference/models/master-data.model';
import { AmsStatCard } from '@ui/stat-card/stat-card';

/** FC W2 (plan §5): the family's stored totals (F8: the server recomputes them on every change) as stat cards. */
@Component({
  selector: 'app-family-stats',
  imports: [AmsStatCard],
  template: `
    @if (totals(); as t) {
      <div class="family-stats" data-testid="family-stats">
        <ams-stat-card label="الأفراد" [value]="t.membersCount" caption="فرد نشط" icon="users" data-testid="stat-members" />
        <ams-stat-card label="إجمالي الدخل" [value]="money(t.totalIncome)" tone="success" data-testid="stat-income" />
        <ams-stat-card label="إجمالي المصروفات" [value]="money(t.totalExpenses)" tone="warning" data-testid="stat-expenses" />
        <ams-stat-card label="صافي الدخل" [value]="money(t.netIncome)" [tone]="t.netIncome < 0 ? 'danger' : 'neutral'" data-testid="stat-net" />
        <ams-stat-card label="نصيب الفرد" [value]="t.incomePerCapita === null ? null : money(t.incomePerCapita)" data-testid="stat-per-capita" />
        <ams-stat-card label="الاحتياجات المفتوحة" [value]="t.openNeedsCount" [caption]="'من ' + t.totalNeedsCount" tone="info" data-testid="stat-open-needs" />
        <ams-stat-card label="بنود في الانتظار" [value]="t.waitingLinesCount" [tone]="t.waitingLinesCount ? 'warning' : 'neutral'" data-testid="stat-waiting" />
        <ams-stat-card label="تكلفة الاحتياجات المفتوحة" [value]="money(t.openNeedsOneTimeCost)" [caption]="'شهريًا ' + money(t.openNeedsMonthlyCost)" data-testid="stat-needs-cost" />
      </div>
    }
  `,
  styles: `
    .family-stats {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
      gap: var(--s3);
      margin-bottom: var(--s4);
    }
  `,
})
export class FamilyStats {
  readonly totals = input<FamilyTotals | null>(null);
  protected readonly money = money;
}
