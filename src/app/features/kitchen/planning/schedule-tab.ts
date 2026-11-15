import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ScopeStore } from '@data/reference/scope.store';
import { KitchenPlanningApiService } from '@data/kitchen/kitchen-planning-api.service';
import type { ScheduleItem } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsPill } from '@ui/pill/pill';
import { addDays, todayCairo, weekdayOf } from '@util/date';
import { safeRxResource } from '@util/safe-resource';
import { kitchenPill } from '../shared/kitchen-pill';
import { count } from './plan-text';
import { SeasonSelect } from './season-select';

/** Sunday = 0 … Saturday = 6 (`weekdayOf`). */
const DAY_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

/** The Saturday that starts the week holding `iso` (the organisation's week runs Saturday → Friday). */
function weekStart(iso: string): string {
  return addDays(iso, -((weekdayOf(iso) + 1) % 7));
}

/**
 * KW2 (BRD OP-10): «جدول الإنتاج» — the production lines by planned date across meals
 * (`GET /api/kitchen/schedule?from&to&kitchenId&seasonId`), one week at a glance (Saturday → Friday, this week by default,
 * «الأسبوع السابق / التالي»), grouped by day. A row opens the line card; its operational plan links to the plan page.
 */
@Component({
  selector: 'app-kitchen-schedule-tab',
  imports: [RouterLink, AmsButton, AmsCard, AmsDate, AmsEmpty, AmsPill, SeasonSelect],
  styleUrl: './kw-page.scss',
  template: `
    <div class="pagehead">
      <div>
        <h1>جدول الإنتاج</h1>
        <p>بنود الإنتاج حسب تاريخها المخطط، لكل الوجبات.</p>
      </div>
    </div>

    <div class="filters">
      <app-kitchen-season-select [(value)]="seasonId" [allowAll]="true" [defaultActive]="false" />
      <div class="actions">
        <ams-button size="sm" data-testid="ksched-prev" (click)="shift(-7)"
          >الأسبوع السابق</ams-button
        >
        <ams-button size="sm" data-testid="ksched-today" (click)="from.set(thisWeek)"
          >هذا الأسبوع</ams-button
        >
        <ams-button size="sm" data-testid="ksched-next" (click)="shift(7)"
          >الأسبوع التالي</ams-button
        >
      </div>
      <span class="check">من <ams-date [value]="from()" /> إلى <ams-date [value]="to()" /></span>
    </div>

    @if (res.isLoading() && !res.hasValue()) {
      <div class="loading">جارٍ التحميل…</div>
    } @else if (res.error()) {
      <div class="missing" role="alert">
        تعذّر تحميل الجدول.
        <ams-button size="sm" (click)="res.reload()">إعادة المحاولة</ams-button>
      </div>
    } @else if (total() === 0) {
      <ams-empty message="لا بنود مخططة في هذا الأسبوع." />
    } @else {
      @for (d of days(); track d.date) {
        <ams-card
          [heading]="d.dayName"
          [subheading]="d.items.length ? count(d.items.length) + ' بند' : ''"
          [class.today]="d.date === today"
        >
          <p class="note">
            <ams-date [value]="d.date" />
            @if (d.date === today) {
              · اليوم
            }
          </p>
          @if (d.items.length === 0) {
            <p class="empty-note">لا بنود.</p>
          } @else {
            <div class="rows">
              @for (it of d.items; track it.lineId) {
                @let p = pill(it.status);
                <div class="row" data-testid="ksched-row">
                  <div>
                    <a [routerLink]="['/kitchen/lines', it.lineId]"
                      ><b>{{ it.mealNameAr ?? '—' }}</b></a
                    >
                    <span class="meta">
                      <span dir="ltr">{{ it.number }}</span> · طلب
                      <a [routerLink]="['/kitchen/requests', it.requestId]" dir="ltr">{{
                        it.requestNumber
                      }}</a>
                      @if (it.operationalPlanId) {
                        · خطة
                        <a
                          [routerLink]="['/kitchen/operational-plans', it.operationalPlanId]"
                          dir="ltr"
                          >{{ it.operationalPlanNumber }}</a
                        >
                      } @else {
                        · بلا خطة تشغيلية
                      }
                    </span>
                  </div>
                  <div class="end">
                    <span
                      >{{ count(it.producedServings) }} / {{ count(it.plannedServings) }} حصة</span
                    >
                    <ams-pill [variant]="p.variant">{{ p.label }}</ams-pill>
                  </div>
                </div>
              }
            </div>
          }
        </ams-card>
      }
    }
  `,
  styles: `
    .today {
      outline: 2px solid var(--accent, var(--border));
      border-radius: var(--r-card);
    }
  `,
})
export class ScheduleTab {
  private readonly api = inject(KitchenPlanningApiService);
  private readonly scope = inject(ScopeStore);
  protected readonly count = count;
  protected readonly today = todayCairo();
  protected readonly thisWeek = weekStart(this.today);

  protected readonly seasonId = signal('');
  protected readonly from = signal(this.thisWeek);
  protected readonly to = computed(() => addDays(this.from(), 6));

  protected shift(days: number): void {
    this.from.update((f) => addDays(f, days));
  }

  protected readonly res = safeRxResource({
    params: () => ({
      from: this.from(),
      to: this.to(),
      kitchenId: this.scope.selectedKitchenId(),
      seasonId: this.seasonId(),
    }),
    stream: ({ params }) =>
      this.api.schedule(params.from, params.to, {
        kitchenId: params.kitchenId,
        seasonId: params.seasonId || null,
      }),
  });
  protected readonly total = computed(() => (this.res.value() ?? []).length);

  protected readonly days = computed(() => {
    const items = this.res.value() ?? [];
    const out: { date: string; dayName: string; items: ScheduleItem[] }[] = [];
    for (let i = 0; i < 7; i++) {
      const date = addDays(this.from(), i);
      out.push({
        date,
        dayName: DAY_AR[weekdayOf(date)],
        items: items
          .filter((x) => x.plannedDate === date)
          .sort((a, b) => (a.mealNameAr ?? '').localeCompare(b.mealNameAr ?? '', 'ar')),
      });
    }
    return out;
  });

  protected pill(status: string) {
    return kitchenPill('kitchenLineStatus', status);
  }
}
