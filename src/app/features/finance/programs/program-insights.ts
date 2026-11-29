import { Component, computed, input } from '@angular/core';
import { formatMonth } from '@core/date/date';
import { money, number } from '@core/format/format';
import type { ProgramDashboard, ProgramDetail, ProgramForecast, SponsorReminder, SponsorReminderList } from '@data/finance/models/program.model';
import { waHref } from '@util/phone';
import { safeHttpResource } from '@util/safe-resource';
import { AmsButton } from '@ui/button/button';
import { AmsKpiRow, KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsPill } from '@ui/pill/pill';
import { safeValue } from '../shared/finance-errors';

/**
 * SE-4: «اللوحة» - the program at a glance (`GET …/dashboard`), the next three months (`GET …/forecast`) and this month's
 * sponsor reminders (`GET …/reminders`). Every figure is the API's (computed on read); the WhatsApp link is built here from
 * the sponsor's phone (`waHref` - an Egyptian mobile, else «—») with a short message naming what is still due.
 */
@Component({
  selector: 'app-program-insights',
  imports: [AmsButton, AmsKpiRow, AmsPill],
  templateUrl: './program-insights.html',
  styleUrl: '../shared/finance.scss',
})
export class ProgramInsights {
  protected readonly money = money;
  protected readonly number = number;
  protected readonly formatMonth = formatMonth;

  readonly program = input.required<ProgramDetail>();

  protected readonly dashboard = safeHttpResource<ProgramDashboard>(() => `/api/finance/programs/${this.program().id}/dashboard`);
  protected readonly forecast = safeHttpResource<ProgramForecast>(() => ({
    url: `/api/finance/programs/${this.program().id}/forecast`,
    params: { months: 3 },
  }));
  protected readonly reminders = safeHttpResource<SponsorReminderList>(() => `/api/finance/programs/${this.program().id}/reminders`);

  protected readonly d = computed(() => safeValue(this.dashboard));
  protected readonly f = computed(() => safeValue(this.forecast));
  protected readonly r = computed(() => safeValue(this.reminders));

  protected readonly families = computed<readonly KpiItem[]>(() => {
    const d = this.d();
    if (!d) return [];
    return [
      {
        key: 'active',
        label: 'مستفيدون نشطون',
        value: number(d.activeEnrollments),
        detail: d.targetFamilies !== null ? `الهدف ${number(d.targetFamilies)}` : null,
      },
      { key: 'waiting', label: 'في الانتظار', value: number(d.waitingEnrollments) },
      { key: 'paused', label: 'موقوفون', value: number(d.pausedEnrollments) },
      { key: 'sponsors', label: 'كفلاء نشطون', value: number(d.activeSponsors) },
    ];
  });

  protected readonly moneyKpis = computed<readonly KpiItem[]>(() => {
    const d = this.d();
    if (!d) return [];
    return [
      { key: 'committed', label: 'المطلوب من الكفلاء هذا الشهر', value: money(d.committedThisMonth) },
      {
        key: 'collected',
        label: 'المحصّل هذا الشهر',
        value: money(d.collectedThisMonth),
        detail: `نقدي ${money(d.cashThisMonth)} · عيني ${money(d.goodsThisMonth)}`,
        tone: d.collectedThisMonth < d.committedThisMonth ? 'warn' : null,
      },
      { key: 'pool', label: 'رصيد البرنامج العام', value: money(d.pool), tone: d.pool < 0 ? 'danger' : null },
      { key: 'held', label: 'أموال مخصّصة لمكفولين', value: money(d.earmarkedHeld) },
      { key: 'owe', label: 'على الكفلاء المتأخرين', value: money(d.sponsorsOwe), tone: d.sponsorsOwe > 0 ? 'danger' : null },
      { key: 'pendingGoods', label: 'عيني بانتظار الاستلام', value: money(d.pendingGoodsValue) },
    ];
  });

  protected readonly workKpis = computed<readonly KpiItem[]>(() => {
    const d = this.d();
    if (!d) return [];
    return [
      { key: 'prepared', label: 'أوامر مُعدّة', value: number(d.preparedOrders) },
      { key: 'approved', label: 'أوامر معتمدة', value: number(d.approvedOrders) },
      { key: 'pendingDeliveries', label: 'تسليمات لم تؤكَّد', value: number(d.pendingDeliveries) },
      { key: 'delivered', label: 'سُلّم هذا الشهر', value: number(d.deliveredThisMonth) },
      { key: 'overdue', label: 'مستحقات متأخرة', value: number(d.overdueRows), tone: d.overdueRows > 0 ? 'danger' : null },
      {
        key: 'next30',
        label: 'مستحقات 30 يومًا',
        value: number(d.next30.rows),
        detail: `نقدي ${money(d.next30.cashRequired)} · عيني ${money(d.next30.goodsValue)}`,
        tone: d.next30.heldRows > 0 ? 'warn' : null,
      },
    ];
  });

  protected readonly owing = computed(() => (this.r()?.sponsors ?? []).filter((s) => s.remaining > 0));
  protected readonly settled = computed(() => (this.r()?.sponsors ?? []).filter((s) => s.remaining <= 0));

  /** The WhatsApp link with a short message, or null when the phone is not an Egyptian mobile. */
  protected whatsApp(s: SponsorReminder): string | null {
    const base = waHref(s.phone);
    if (!base) return null;
    const list = this.r();
    const text =
      `السلام عليكم ${s.sponsorNameAr}، نذكّركم بالتزامكم في برنامج «${list?.programNameAr ?? this.program().nameAr}»: ` +
      `المطلوب حتى ${formatMonth(list?.month ?? null)} ${money(s.requiredToDate)}، المدفوع ${money(s.paidToDate)}، ` +
      `والمتبقي ${money(s.remaining)}. جزاكم الله خيرًا.`;
    return `${base}?text=${encodeURIComponent(text)}`;
  }

  protected reload(): void {
    this.dashboard.reload();
    this.forecast.reload();
    this.reminders.reload();
  }
}
