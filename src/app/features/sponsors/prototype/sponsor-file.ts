// PROTOTYPE - throwaway. One sponsor's money, sponsorships and last payments: the side window of (أ) and the open file of (ج).
import { Component, computed, input } from '@angular/core';
import { money } from '@core/format/format';
import type { SponsorListItem } from '@data/sponsors/sponsors-api.service';
import { countAr, formatDateOnly } from '@util/date';
import { paymentsOf, sponsorshipsOf } from './prototype-data';

@Component({
  selector: 'app-sponsor-file',
  template: `
    <dl class="due" [class.due--late]="(s().lateEarlierMonths ?? 0) > 0">
      <div><dt>المستحق الآن</dt><dd class="big">{{ money(s().totalDue) }}</dd></div>
      <div><dt>متبقٍ هذا الشهر</dt><dd>{{ money(s().remainingThisMonth) }}</dd></div>
      <div><dt>متأخرات سابقة</dt><dd>{{ money(s().lateEarlierMonths) }}</dd></div>
      <div><dt>الرصيد</dt><dd>{{ money(s().advance) }}</dd></div>
    </dl>
    <h3>الكفالات</h3>
    @for (r of sponsorships(); track r.number) {
      <p class="line"><span><b>{{ r.nameAr }}</b><small><span dir="ltr">{{ r.number }}</span> · {{ families(r.families) }}</small></span><span class="num">{{ money(r.monthly) }} شهريًا</span></p>
    } @empty { <p class="none">لا كفالات نشطة.</p> }
    <h3>آخر الدفعات</h3>
    @for (p of payments(); track p.date) {
      <p class="line"><span><b>{{ date(p.date) }}</b><small>{{ p.forAr }}</small></span><span class="num">{{ money(p.amount) }}</span></p>
    } @empty { <p class="none">لم يدفع شيئًا بعد.</p> }
  `,
  styles: `
    .due { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: var(--s3); margin: 0; padding: var(--s4); border: 1px solid var(--border-card); border-radius: var(--r-card); background: var(--accent-bg); }
    .due--late { background: var(--danger-bg); border-color: var(--danger-bd); }
    dt { color: var(--text-2); font-size: var(--fs-sm); }
    dd { margin: 0; font-weight: 700; color: var(--text); white-space: nowrap; }
    .big { font-size: var(--fs-card); }
    .due--late .big { color: var(--danger); }
    h3 { margin: var(--s5) 0 var(--s1); font-size: var(--fs-search); color: var(--heading); }
    .line { display: flex; justify-content: space-between; align-items: center; gap: var(--s3); margin: 0; padding: var(--s3) 0; border-bottom: 1px solid var(--border); }
    .line b { display: block; font-weight: 500; }
    small { color: var(--text-3); font-size: var(--fs-sm); }
    .num { white-space: nowrap; }
    .none { color: var(--text-3); margin: var(--s2) 0; }
  `,
})
export class SponsorFile {
  readonly s = input.required<SponsorListItem>();
  protected readonly money = money;
  protected readonly date = formatDateOnly;
  protected readonly families = (n: number) => countAr(n, 'أسرة واحدة', 'أسرتان', 'أسر', 'أسرة');
  protected readonly sponsorships = computed(() => sponsorshipsOf(this.s()));
  protected readonly payments = computed(() => paymentsOf(this.s()));
}
