// PROTOTYPE - throwaway. (ب) «المتابعة»: who to call today. No table: the sponsors stand in groups by what is asked of them now.
import { Component, computed } from '@angular/core';
import { money } from '@core/format/format';
import type { SponsorListItem } from '@data/sponsors/sponsors-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsContactLinks } from '@ui/contact-links/contact-links';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { daysAgo } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { seesMoney, sponsors, wouldDo } from './prototype-data';

@Component({
  selector: 'app-sponsors-variant-b',
  imports: [AmsButton, AmsContactLinks, AmsPageFrame],
  template: `
    <ams-page-frame>
      <h1 frameTitle>الكفلاء</h1>
      <ams-button frameActions (click)="wouldDo('قائمة كل الكفلاء، بالبحث والتصفية')">كل الكفلاء</ams-button>
      <ams-button frameMain variant="primary" (click)="wouldDo('نافذة «كفيل جديد» كما هي اليوم')">كفيل جديد</ams-button>
      @if (seesMoney()) {
        <div frameFigures class="month">
          <span><b>{{ money(paid()) }}</b> وصل هذا الشهر من {{ money(required()) }}</span>
          <span class="month__bar" aria-hidden="true"><i [style.width.%]="(paid() / required()) * 100"></i></span>
          <span class="month__late"><b>{{ money(late()) }}</b> متأخرات من شهور سابقة</span>
        </div>
      }
      <div class="cols" [class.cols--one]="!seesMoney()">
        @for (g of groups(); track g.key) {
          <section [class]="'g g--' + g.key">
            <h2>{{ g.title }} <span class="g__n">{{ g.rows.length }}</span>@if (g.sum !== null) {<span class="g__sum">{{ money(g.sum) }}</span>}</h2>
            @for (s of g.rows; track s.id) {
              <article>
                <div class="who">
                  <b class="ams-row__name" [title]="s.nameAr">{{ s.nameAr }}</b>
                  <span class="ams-row__sub">{{ why(s, g.key) }}</span>
                </div>
                @if (g.key === 'late' || g.key === 'due') { <b class="amount">{{ money(s.totalDue) }}</b> }
                @if (g.key === 'late' || g.key === 'due') {
                  <div class="acts">
                    <ams-contact-links [phone]="s.phone" [name]="s.nameAr" [compact]="true" />
                    <ams-button size="sm" (click)="wouldDo('نافذة «تسجيل دفعة» من ' + s.nameAr)">تسجيل دفعة</ams-button>
                  </div>
                } @else { <ams-contact-links [phone]="s.phone" [name]="s.nameAr" [compact]="true" /> }
              </article>
            }
          </section>
        }
      </div>
    </ams-page-frame>
  `,
  styles: `
    h1 { margin: 0; font-size: var(--fs-page); }
    .month { display: grid; grid-template-columns: auto minmax(80px, 1fr) auto; align-items: center; gap: var(--s4); padding: var(--s3) var(--s4); border: 1px solid var(--border-card); border-radius: var(--r-card); color: var(--text-2); }
    .month b { color: var(--text); font-size: var(--fs-search); white-space: nowrap; }
    .month__bar { height: 10px; border-radius: var(--r-pill); background: var(--accent-bg); overflow: hidden; }
    .month__bar i { display: block; height: 100%; background: var(--accent); border-radius: inherit; }
    .month__late b { color: var(--danger); }
    .cols { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: var(--s4); align-items: start; padding-bottom: var(--s8); }
    .cols--one { grid-template-columns: minmax(0, 1fr); }
    .g { border: 1px solid var(--border-card); border-radius: var(--r-card); overflow: hidden; background: var(--surface); }
    .g--late { grid-column: 1; border-color: var(--danger-bd); }
    .g--due { grid-column: 1; border-color: var(--warning-bd); }
    .g--done { grid-column: 2; grid-row: 1 / span 2; }
    .cols--one .g { grid-column: 1; grid-row: auto; }
    h2 { display: flex; align-items: center; gap: var(--s2); margin: 0; padding: var(--s3) var(--s4); font-size: var(--fs-search); color: var(--heading); background: var(--accent-bg); }
    .g--late h2 { background: var(--danger-bg); color: var(--danger); }
    .g--due h2 { background: var(--warning-bg); color: var(--warning); }
    .g__n { font-weight: 500; font-size: var(--fs-sm); }
    .g__sum { margin-inline-start: auto; }
    article { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: var(--s4); padding: var(--s3) var(--s4); border-top: 1px solid var(--border); }
    .g--done article, .cols--one article { grid-template-columns: minmax(0, 1fr) auto; }
    .who { min-width: 0; }
    .who .ams-row__sub { white-space: normal; }
    .amount { font-size: var(--fs-search); white-space: nowrap; }
    .g--late .amount { color: var(--danger); }
    .acts { display: flex; align-items: center; gap: var(--s2); }
    @media (max-width: 1180px) { .cols { grid-template-columns: minmax(0, 1fr); } .g { grid-column: 1; grid-row: auto; } }
    @media (max-width: 560px) {
      .month { grid-template-columns: minmax(0, 1fr); gap: var(--s2); }
      .g--late article, .g--due article { grid-template-columns: minmax(0, 1fr) auto; }
      .acts { grid-column: 1 / -1; justify-content: space-between; }
    }
  `,
})
export class VariantB {
  protected readonly wouldDo = wouldDo;
  protected readonly money = money;
  protected readonly seesMoney = seesMoney;
  private readonly sum = (of: (s: SponsorListItem) => number | null) => sponsors().reduce((n, s) => n + (of(s) ?? 0), 0);
  protected readonly paid = computed(() => this.sum((s) => s.paidThisMonth));
  protected readonly required = computed(() => this.sum((s) => s.requiredThisMonth) || 1);
  protected readonly late = computed(() => this.sum((s) => s.lateEarlierMonths));

  protected readonly groups = computed(() => {
    const all = sponsors();
    // Without the money nobody can be sorted by what they owe: one plain list.
    if (!seesMoney()) return [{ key: 'all', title: 'كل الكفلاء', rows: all, sum: null }];
    const late = all.filter((s) => s.isLate);
    const due = all.filter((s) => !s.isLate && (s.remainingThisMonth ?? 0) > 0);
    const done = all.filter((s) => s.isActive && !s.isLate && !(s.remainingThisMonth ?? 0));
    const total = (rows: readonly SponsorListItem[]) => rows.reduce((n, s) => n + (s.totalDue ?? 0), 0);
    return [
      { key: 'late', title: 'عليهم متأخرات', rows: late, sum: total(late) },
      { key: 'due', title: 'مطلوب منهم هذا الشهر', rows: due, sum: total(due) },
      { key: 'done', title: 'لا شيء مطلوب منهم', rows: done, sum: null },
    ].filter((g) => g.rows.length);
  });

  protected why(s: SponsorListItem, group: string): string {
    const last = s.lastPaymentDate ? `آخر دفعة ${daysAgo(s.lastPaymentDate)}` : 'لم يدفع بعد';
    if (group === 'late') return `${last} · منها ${money(s.lateEarlierMonths)} من شهور سابقة`;
    if (group === 'due') return (s.paidThisMonth ?? 0) > 0 ? `دفع ${money(s.paidThisMonth)} من ${money(s.requiredThisMonth)}` : last;
    if (group === 'done') return !s.monthlyCommitment ? 'بلا كفالة نشطة' : (s.advance ?? 0) > 0 ? `سدد، وله رصيد ${money(s.advance)}` : 'سدد هذا الشهر';
    return enumLabel('supplierType', s.supplierType);
  }
}
