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
import { AmsSegmented, type SegmentOption } from '@ui/segmented/segmented';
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
  imports: [RouterLink, AmsButton, AmsCard, AmsDate, AmsEmpty, AmsPill, AmsSegmented, SeasonSelect],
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
      <ams-segmented label="طريقة العرض" [options]="views" [(value)]="view" />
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
    } @else if (view() === 'grid') {
      <div class="grid-wrap">
        <table class="week" data-testid="ksched-grid">
          <caption class="sr-only">الأسبوع حسب الوجبة</caption>
          <thead>
            <tr>
              <th scope="col">الوجبة</th>
              @for (d of days(); track d.date) {
                <th scope="col" [class.is-today]="d.date === today">
                  {{ d.dayName }}<br /><span class="week__date"><ams-date [value]="d.date" /></span>
                </th>
              }
            </tr>
          </thead>
          <tbody>
            @for (m of grid(); track m.mealId) {
              <tr>
                <th scope="row">{{ m.mealNameAr ?? '—' }}</th>
                @for (c of m.cells; track c.date) {
                  <td [class]="'cell ' + c.tone" [class.is-today]="c.date === today">
                    @if (c.items.length) {
                      <a [routerLink]="c.link" data-testid="ksched-cell" [attr.title]="c.title">
                        <b dir="ltr">{{ count(c.produced) }}/{{ count(c.planned) }}</b>
                        @if (c.items.length > 1) {
                          <span class="cell__n">{{ count(c.items.length) }} بند</span>
                        }
                      </a>
                    }
                  </td>
                }
              </tr>
            }
          </tbody>
        </table>
      </div>
      <p class="legend">
        <span class="cell is-done">مكتمل</span> <span class="cell is-late">متأخر</span>
        <span class="cell is-missed">فائت أو مغلق ناقصًا</span> <span class="cell">قادم</span> · الخلية: منتج / مخطط (حصص).
      </p>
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
    .grid-wrap {
      overflow-x: auto;
      border: 1px solid var(--border);
      border-radius: var(--r-card);
    }
    .week {
      width: 100%;
      min-width: 720px;
      border-collapse: collapse;
      font-size: var(--fs-sm);
    }
    .week th,
    .week td {
      padding: var(--s2);
      border-bottom: 1px solid var(--border);
      text-align: center;
    }
    .week th[scope='row'] {
      text-align: start;
      font-weight: 600;
    }
    .week__date {
      font-weight: 400;
      color: var(--text-2);
    }
    .week .is-today {
      box-shadow: inset 0 -2px 0 var(--accent);
    }
    .cell a {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      color: inherit;
      text-decoration: none;
    }
    .cell__n {
      font-size: 11px;
      color: var(--text-2);
    }
    .cell.is-done {
      background: var(--success-bg);
    }
    .cell.is-late {
      background: var(--warning-bg);
    }
    .cell.is-missed {
      background: var(--danger-bg);
    }
    .legend {
      display: flex;
      flex-wrap: wrap;
      gap: var(--s2);
      align-items: center;
      margin: 0;
      font-size: 12px;
      color: var(--text-2);
    }
    .legend .cell {
      padding: 2px var(--s2);
      border: 1px solid var(--border);
      border-radius: var(--r-sm, 4px);
    }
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

  /** K-R4 (planning B): the week as a grid - one row per meal, one column per day. */
  protected readonly views: readonly SegmentOption[] = [
    { value: 'grid', label: 'شبكة' },
    { value: 'list', label: 'قائمة' },
  ];
  protected readonly view = signal('grid');

  protected readonly grid = computed(() => {
    const items = this.res.value() ?? [];
    const meals = new Map<string, string | null>();
    for (const x of items) if (!meals.has(x.mealId)) meals.set(x.mealId, x.mealNameAr);
    return [...meals.entries()]
      .sort((a, b) => (a[1] ?? '').localeCompare(b[1] ?? '', 'ar'))
      .map(([mealId, mealNameAr]) => ({
        mealId,
        mealNameAr,
        cells: this.days().map((d) => cell(d.date, this.today, d.items.filter((x) => x.mealId === mealId))),
      }));
  });

  protected pill(status: string) {
    return kitchenPill('kitchenLineStatus', status);
  }
}

const DONE = new Set(['Produced']);
const SHORT = new Set(['ClosedShort', 'Cancelled']);

/** One grid cell: the day's lines of one meal, summed; it links to their operational plan when they share one, else the line. */
function cell(date: string, today: string, items: readonly ScheduleItem[]) {
  const planned = items.reduce((a, x) => a + x.plannedServings, 0);
  const produced = items.reduce((a, x) => a + x.producedServings, 0);
  const plans = new Set(items.map((x) => x.operationalPlanId));
  const plan = plans.size === 1 ? [...plans][0] : null;
  const link = plan ? ['/kitchen/operational-plans', plan] : items.length ? ['/kitchen/lines', items[0].lineId] : null;
  let tone = '';
  if (items.length) {
    if (items.some((x) => SHORT.has(x.status))) tone = 'is-missed';
    else if (items.every((x) => DONE.has(x.status))) tone = 'is-done';
    else if (date < today) tone = 'is-late';
  }
  const title = items.map((x) => `${x.number} · ${kitchenPill('kitchenLineStatus', x.status).label}`).join('\n');
  return { date, items, planned, produced, link, tone, title };
}
