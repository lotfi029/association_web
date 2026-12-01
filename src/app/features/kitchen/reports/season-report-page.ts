import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { formatDateOnly, formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { withParsedBlobError } from '@core/http/blob-error';
import { fileNameFrom, saveBlob } from '@core/http/download';
import { KitchenReportsApiService } from '@data/kitchen/kitchen-reports-api.service';
import { firstValueFrom } from 'rxjs';
import { money, number } from '@core/format/format';
import type { MealPlanSummary, MissedByReason, SeasonReport, SeasonReportMaterial } from '@data/kitchen/models/kv2.model';
import type { SeasonSponsorItem } from '@data/kitchen/models/season.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsPill } from '@ui/pill/pill';
import { AmsPrintPage } from '@ui/print-page/print-page';
import type { ReportTableVm } from '@ui/report-shell/report-view-model';
import { AmsTableGroup } from '@ui/table/table-group';
import { enumLabel } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import { kitchenPill } from '../shared/kitchen-pill';

const optional = (v: number | null) => (v === null ? '—' : number(v));

/**
 * KW7 (BRD RP-10/RP-15, SE-4) — «تقرير الموسم»: `GET /api/kitchen/reports/season/{id}` - planning against the targets, the
 * meal plans, missed servings by reason, production (cost «—» without `Kitchen.Costing.View`), meals out, materials and the
 * declared sponsors. A closed season's report is frozen at close (`frozen`); `stale` says the frozen copy predates a later
 * change. Printable with `ams-print-page`. Replaces R2.
 */
@Component({
  selector: 'app-kitchen-season-report-page',
  imports: [RouterLink, AmsButton, AmsCard, AmsKpiRow, AmsPill, AmsPrintPage, AmsTableGroup],
  template: `
    @if (report.error()) {
      <ams-card>
        <p class="sr__error" role="alert">{{ errorText() }}</p>
        <ams-button variant="secondary" size="sm" (click)="report.reload()">إعادة المحاولة</ams-button>
      </ams-card>
    } @else if (data(); as r) {
      <div class="sr__bar no-print">
        <a routerLink="/kitchen/setup" [queryParams]="{ tab: 'seasons', open: r.seasonId }">← المواسم</a>
        <ams-button variant="secondary" size="sm" (click)="print()">طباعة</ams-button>
      </div>
      <ams-print-page [title]="'تقرير الموسم — ' + r.seasonNameAr" [subtitle]="subtitle()" [signatures]="['مدير المطبخ', 'الإدارة']">
        <header class="sr__head">
          <h1 class="sr__title">تقرير الموسم «{{ r.seasonNameAr }}» <span class="sr__code" dir="ltr">{{ r.seasonCode }}</span></h1>
          <p class="sr__meta">
            {{ r.kitchenNameAr ?? '—' }} · {{ formatDateOnly(r.startDate) }} — {{ formatDateOnly(r.endDate) }}
            <ams-pill [variant]="statusPill().variant">{{ statusPill().label }}</ams-pill>
          </p>
          @if (r.frozen) {
            <p class="sr__note">تقرير مجمَّد عند الإغلاق في {{ formatInstantCairo(r.frozenAtUtc) }}.</p>
          }
          @if (r.stale) {
            <p class="sr__note sr__note--warn">تغيّرت بيانات الموسم بعد التجميد — الأرقام هنا هي المجمَّدة.</p>
          }
          @if (r.carryOverToSeasonId) {
            <p class="sr__note">رُحِّل رصيد مخزن المطبخ إلى موسم لاحق عند الإغلاق.</p>
          }
        </header>

        <section class="sr__section">
          <h2>التخطيط</h2>
          <ams-kpi-row label="أرقام التخطيط" [items]="planningKpis()" />
        </section>

        <section class="sr__section">
          <h2>الإنتاج</h2>
          <ams-kpi-row label="أرقام الإنتاج" [items]="productionKpis()" />
        </section>

        <section class="sr__section">
          <h2>الوجبات</h2>
          <ams-kpi-row label="أرقام الوجبات" [items]="mealKpis()" />
        </section>

        <section class="sr__section">
          <ams-table-group [tables]="tables()" />
        </section>
      </ams-print-page>
      <!-- FIX-K1: «خطاب الكافل» per sponsor - built by the API from this same report (frozen after close), on the letterhead. -->
      @if (letterSponsors().length > 0) {
        <ams-card class="no-print" data-testid="sponsor-letters">
          <h2 class="sr__letters-title">خطابات الكفلاء</h2>
          <ul class="sr__letters">
            @for (s of letterSponsors(); track s.supplierId) {
              <li>
                <span>{{ s.supplierNameAr ?? '—' }}</span>
                <span class="sr__letter-actions">
                  <ams-button variant="secondary" size="sm" [disabled]="letterBusy() === s.supplierId" (click)="letter(r.seasonId, s.supplierId, 'pdf')">خطاب الكافل · بي دي إف</ams-button>
                  <ams-button variant="ghost" size="sm" [disabled]="letterBusy() === s.supplierId" (click)="letter(r.seasonId, s.supplierId, 'docx')">وورد</ams-button>
                </span>
              </li>
            }
          </ul>
          @if (letterError(); as msg) {
            <p class="sr__error" role="alert">{{ msg }}</p>
          }
        </ams-card>
      }
    } @else {
      <div class="sr__loading">جارٍ التحميل…</div>
    }
  `,
  styles: `
    :host { display: block; }
    .sr__bar { display: flex; justify-content: space-between; align-items: center; margin-bottom: var(--s4); }
    .sr__head { margin-bottom: var(--s4); }
    .sr__title { font-size: var(--fs-page); margin: 0 0 var(--s2); }
    .sr__code { font-size: var(--fs-sm); color: var(--text-2); }
    .sr__meta { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2); margin: 0; color: var(--text-2); }
    .sr__note { margin: var(--s2) 0 0; font-size: var(--fs-sm); color: var(--text-2); }
    .sr__note--warn { color: var(--warning); }
    .sr__section { margin-top: var(--s5); }
    .sr__section h2 { font-size: var(--fs-card); margin: 0 0 var(--s3); }
    .sr__error { color: var(--danger); margin: 0 0 var(--s3); }
    .sr__loading { padding: var(--s8) var(--s5); text-align: center; color: var(--text-3); }
    .sr__letters-title { font-size: var(--fs-card); margin: 0 0 var(--s3); }
    .sr__letters { list-style: none; margin: 0; padding: 0; }
    .sr__letters li { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: var(--s2); padding: var(--s2) 0; border-bottom: 1px solid var(--border); }
    .sr__letter-actions { display: inline-flex; gap: var(--s2); }
  `,
})
export class SeasonReportPage {
  private readonly route = inject(ActivatedRoute);
  private readonly errors = inject(ErrorDisplayService);
  private readonly reportsApi = inject(KitchenReportsApiService);
  protected readonly letterBusy = signal<string | null>(null);
  protected readonly letterError = signal<string | null>(null);

  /** FIX-K1: one entry per sponsor (a sponsor with two roles gets one letter). */
  protected readonly letterSponsors = computed(() => {
    const seen = new Set<string>();
    return (this.data()?.sponsors ?? []).filter((s) => s.isActive && !seen.has(s.supplierId) && !!seen.add(s.supplierId));
  });

  protected async letter(seasonId: string, supplierId: string, format: 'pdf' | 'docx'): Promise<void> {
    this.letterBusy.set(supplierId);
    this.letterError.set(null);
    try {
      const res = await firstValueFrom(this.reportsApi.sponsorLetter(seasonId, supplierId, format));
      saveBlob(res.body ?? new Blob([]), fileNameFrom(res.headers.get('Content-Disposition')) ?? `sponsor-letter.${format}`);
    } catch (raw) {
      const e = await withParsedBlobError(raw);
      this.letterError.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر تجهيز الخطاب.');
    } finally {
      this.letterBusy.set(null);
    }
  }
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatInstantCairo = formatInstantCairo;

  private readonly seasonId = toSignal(this.route.paramMap, { initialValue: this.route.snapshot.paramMap });
  protected readonly report = safeHttpResource<SeasonReport>(() => {
    const id = this.seasonId().get('seasonId');
    return id ? `/api/kitchen/reports/season/${id}` : undefined;
  });
  protected readonly data = computed(() => (this.report.hasValue() ? this.report.value() : null));

  protected readonly errorText = computed(() => {
    const e = this.report.error();
    return e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر تحميل تقرير الموسم.';
  });

  protected readonly statusPill = computed(() => kitchenPill('kitchenSeasonStatus', this.data()?.status));
  protected readonly subtitle = computed(() => {
    const r = this.data();
    return r ? `${r.kitchenNameAr ?? ''} · ${formatDateOnly(r.startDate)} — ${formatDateOnly(r.endDate)}` : '';
  });

  protected readonly planningKpis = computed<readonly KpiItem[]>(() => {
    const p = this.data()?.planning;
    if (!p) return [];
    return [
      { key: 'target', label: 'المستهدف', value: optional(p.target) },
      { key: 'planned', label: 'المخطط', value: number(p.plannedTotal) },
      { key: 'actual', label: 'المنفذ', value: number(p.actual) },
      { key: 'unplanned', label: 'غير مخطط', value: number(p.unplanned) },
      { key: 'open', label: 'مفتوح', value: number(p.open) },
      { key: 'missed', label: 'فائت', value: number(p.missed), tone: p.missed > 0 ? 'warn' : null },
      { key: 'committed', label: 'ملتزم به', value: number(p.committed) },
    ];
  });

  protected readonly productionKpis = computed<readonly KpiItem[]>(() => {
    const p = this.data()?.production;
    if (!p) return [];
    return [
      { key: 'lines', label: 'بنود الإنتاج', value: number(p.lines) },
      { key: 'runs', label: 'دفعات التشغيل', value: number(p.runs) },
      { key: 'servings', label: 'الحصص المنتجة', value: number(p.produced), detail: `من ${number(p.planned)} مخطط` },
      { key: 'cost', label: 'التكلفة', value: money(p.cost) },
      { key: 'per', label: 'تكلفة الحصة', value: money(p.costPerServing) },
      { key: 'waste', label: 'تكلفة الهدر', value: money(p.wasteCost) },
      { key: 'transit', label: 'قيمة فاقد النقل', value: money(p.transitLossValue) },
    ];
  });

  protected readonly mealKpis = computed<readonly KpiItem[]>(() => {
    const m = this.data()?.meals;
    if (!m) return [];
    return [
      { key: 'produced', label: 'المنتج', value: number(m.produced) },
      { key: 'distributed', label: 'المصروف', value: number(m.distributed) },
      { key: 'wasted', label: 'الهدر', value: number(m.wasted) },
      { key: 'expired', label: 'منه هدر انتهاء صلاحية', value: number(m.expiredWaste) },
      { key: 'remaining', label: 'المتبقي', value: number(m.remaining) },
    ];
  });

  protected readonly tables = computed<readonly ReportTableVm[]>(() => {
    const r = this.data();
    if (!r) return [];
    return [
      {
        title: 'خطط الوجبات',
        columns: [
          { key: 'meal', label: 'الوجبة' },
          { key: 'target', label: 'المستهدف' },
          { key: 'planned', label: 'المخطط' },
          { key: 'actual', label: 'المنفذ' },
          { key: 'missed', label: 'الفائت' },
          { key: 'pct', label: 'الإنجاز' },
        ],
        rows: r.mealPlans,
        cellText: (row: unknown, key: string) => {
          const m = row as MealPlanSummary;
          const f = m.figures;
          switch (key) {
            case 'meal':
              return m.mealNameAr ?? '—';
            case 'target':
              return optional(f.target);
            case 'planned':
              return number(f.plannedTotal);
            case 'actual':
              return number(f.actual);
            case 'missed':
              return number(f.missed);
            case 'pct':
              return f.achievementPercent === null ? '—' : `${number(f.achievementPercent)}٪`;
            default:
              return '';
          }
        },
        empty: 'لا خطط وجبات لهذا الموسم.',
      },
      {
        title: 'الحصص الفائتة حسب السبب',
        columns: [
          { key: 'reason', label: 'السبب' },
          { key: 'missed', label: 'الحصص' },
        ],
        rows: r.missedByReason,
        cellText: (row: unknown, key: string) => {
          const m = row as MissedByReason;
          return key === 'reason' ? enumLabel('kitchenMissedReason', m.reason) : number(m.missed);
        },
        empty: 'لا حصص فائتة.',
      },
      {
        title: 'المواد',
        columns: [
          { key: 'item', label: 'الصنف' },
          { key: 'received', label: 'المستلم' },
          { key: 'shared', label: 'من المشترك' },
          { key: 'returned', label: 'المرتجع' },
          { key: 'net', label: 'صافي المصروف' },
          { key: 'consumed', label: 'المستهلك' },
          { key: 'wasted', label: 'الهدر' },
          { key: 'retained', label: 'المحتجز' },
          { key: 'value', label: 'قيمة المستهلك' },
        ],
        rows: r.materials,
        cellText: (row: unknown, key: string) => {
          const m = row as SeasonReportMaterial;
          switch (key) {
            case 'item':
              return m.itemNameAr ?? '—';
            case 'received':
              return number(m.received);
            case 'shared':
              return number(m.fromShared);
            case 'returned':
              return number(m.returned);
            case 'net':
              return number(m.netIssued);
            case 'consumed':
              return number(m.consumed);
            case 'wasted':
              return number(m.wasted);
            case 'retained':
              return number(m.retained);
            case 'value':
              return money(m.consumedValue);
            default:
              return '';
          }
        },
        empty: 'لا مواد.',
      },
      {
        title: 'الرعاة',
        columns: [
          { key: 'sponsor', label: 'الراعي' },
          { key: 'role', label: 'الدور' },
          { key: 'contribution', label: 'المساهمة' },
          { key: 'pledge', label: 'التعهد' },
        ],
        rows: r.sponsors.filter((s) => s.isActive),
        cellText: (row: unknown, key: string) => {
          const s = row as SeasonSponsorItem;
          switch (key) {
            case 'sponsor':
              return s.supplierNameAr ?? '—';
            case 'role':
              return enumLabel('seasonSponsorRole', s.role);
            case 'contribution':
              return s.contributionAr || '—';
            case 'pledge':
              return money(s.pledgedAmount);
            default:
              return '';
          }
        },
        empty: 'لا رعاة معلنون لهذا الموسم.',
      },
    ];
  });

  protected print(): void {
    window.print();
  }
}
