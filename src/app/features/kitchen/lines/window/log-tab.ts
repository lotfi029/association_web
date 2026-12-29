import { Component, computed, inject } from '@angular/core';
import { money, number } from '@core/format/format';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsOpener } from '@ui/opener/opener';
import { AmsTableCards } from '@ui/table/table-cards';
import { enumLabel } from '@util/enum-labels';
import { lineStatus } from '../line-now';
import { LineBatches } from './line-batches';
import { LineRun } from './line-run';
import { LineStore } from './line-store';

/** Notes the API stored in English before KWZ. */
const NOTES: Readonly<Record<string, string>> = { approved: 'اعتُمد', reopened: 'أُعيد فتحه', 'dev fixture': 'بيانات تجربة (تطوير)' };

/** «الإنتاج والسجل»: the runs (one opens in place), the batches, the dates and the history. */
@Component({
  selector: 'app-kitchen-line-log-pane',
  imports: [AmsTableCards, AmsCard, AmsDate, AmsKpiRow, AmsOpener, LineBatches, LineRun],
  template: `
    @let c = store.card()!;
    <ams-kpi-row [items]="figures()" label="كميات البند" />
    <ams-card heading="الإنتاج">
      <div class="scroll">
        <table amsCards class="mini" data-testid="line-runs">
          <thead>
            <tr>
              <th>التشغيلة</th><th>التاريخ</th><th>البداية</th><th>النهاية</th><th class="n">الحصص</th>
              @if (store.seesCost()) { <th class="n">التكلفة</th><th class="n">تكلفة الهدر</th> }
              <th>الموظف</th>
            </tr>
          </thead>
          <tbody>
            @for (r of c.runs; track r.id) {
              <tr>
                <td>
                  <ams-opener [ltr]="true" [expanded]="store.run() === r.id" [testId]="'line-run-' + r.id" (click)="store.run.set(store.run() === r.id ? null : r.id)">{{ r.number }}</ams-opener>
                </td>
                <td><ams-date [value]="r.runDate" /></td>
                <td><ams-date [value]="r.startAtUtc" time /></td>
                <td><ams-date [value]="r.endAtUtc" time /></td>
                <td class="n" dir="ltr">{{ number(r.servings) }}</td>
                @if (store.seesCost()) {
                  <td class="n">{{ money(r.cost) }}</td>
                  <td class="n">{{ money(r.wasteCost) }}</td>
                }
                <td>{{ store.employeeName(r.employeeId) }}</td>
              </tr>
            } @empty {
              <tr><td [attr.colspan]="store.seesCost() ? 8 : 6" class="muted">لم يُنتج شيء بعد.</td></tr>
            }
          </tbody>
        </table>
      </div>
    </ams-card>
    @if (openRun(); as id) {
      <app-kitchen-line-run [runId]="id" />
    }
    <app-kitchen-line-batches />

    <ams-card heading="التواريخ">
      <dl class="deflist">
        <dt>الجاهزية المتوقعة</dt>
        <dd><ams-date [value]="store.line()?.estReadyDate" /></dd>
        <dt>التفعيل</dt>
        <dd><ams-date [value]="store.line()?.approvedAtUtc" time /></dd>
        <dt>بدء الإنتاج</dt>
        <dd><ams-date [value]="c.firstRunAtUtc" time /></dd>
        <dt>انتهاء الإنتاج</dt>
        <dd><ams-date [value]="c.lastRunAtUtc" time /></dd>
        @if (c.frozen) {
          <dt>جُمّدت البطاقة</dt>
          <dd><ams-date [value]="c.frozenAtUtc" time /></dd>
        }
      </dl>
    </ams-card>

    <ams-card heading="السجل">
      <div class="scroll">
        <table amsCards class="mini" data-testid="line-timeline">
          <thead><tr><th>الوقت</th><th>من</th><th>إلى</th><th>بواسطة</th><th>ملاحظة</th></tr></thead>
          <tbody>
            @for (h of history(); track $index) {
              <tr>
                <td><ams-date [value]="h.atUtc" time /></td>
                <td>{{ h.from }}</td>
                <td>{{ h.to }}</td>
                <td>{{ store.employeeName(h.employeeId) }}</td>
                <td>{{ h.note ?? '—' }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </ams-card>
  `,
  styleUrl: '../kitchen-page.scss',
})
export class LogTab {
  protected readonly store = inject(LineStore);
  protected readonly number = number;
  protected readonly money = money;

  /** The run asked for, while the line has it: an address may name one that was deleted. */
  protected readonly openRun = computed(() => this.store.card()?.runs.find((r) => r.id === this.store.run())?.id ?? null);

  protected readonly figures = computed<readonly KpiItem[]>(() => {
    const c = this.store.card()!;
    return [
      { key: 'planned', label: 'المطلوب', value: number(c.plannedServings) },
      { key: 'produced', label: 'منتج', value: number(c.producedServings) },
      { key: 'open', label: 'مفتوح', value: number(c.openServings) },
      { key: 'over', label: 'فوق المطلوب', value: number(c.overPlan) },
      { key: 'hours', label: 'ساعات الإنتاج', value: number(c.productionHours) },
    ];
  });

  /** In the five statuses. A move between two stored names of one status is no step to a reader, unless it carries a note. */
  protected readonly history = computed(() =>
    (this.store.card()?.timeline ?? [])
      .map((h) => ({ ...h, fromStatus: h.fromStatus && lineStatus(h.fromStatus), toStatus: lineStatus(h.toStatus) }))
      .filter((h) => h.fromStatus !== h.toStatus || h.note)
      .map((h) => ({
        atUtc: h.atUtc,
        employeeId: h.employeeId,
        from: h.fromStatus ? enumLabel('kitchenLineStatus', h.fromStatus) : '—',
        to: enumLabel('kitchenLineStatus', h.toStatus),
        note: h.note && (NOTES[h.note] ?? h.note),
      })),
  );
}
