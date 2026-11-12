import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { formatDateOnly, formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { SettingsPermissions } from '@core/permissions/permissions';
import { KitchenSeasonReportsApiService } from '@data/kitchen/kitchen-season-reports-api.service';
import type {
  SeasonDeclaredRole,
  SeasonInKindLine,
  SeasonPurchaseLine,
  SeasonReport,
  SeasonSponsorBlock,
} from '@data/kitchen/models/kitchen-season-report.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsMetric } from '@ui/metric/metric';
import { AmsPill } from '@ui/pill/pill';
import { AmsPrintPage } from '@ui/print-page/print-page';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { enumLabel } from '@util/enum-labels';
import { anyValue } from '../reports-production/report-format';
import { safeRxResource } from '@util/safe-resource';

interface ChartBar {
  readonly x: number;
  readonly y: number;
  readonly h: number;
  readonly title: string;
}
interface ChartDay {
  readonly key: string;
  readonly produced: ChartBar;
  readonly distributed: ChartBar;
  readonly labelX: number;
  readonly label: string | null;
}

const CHART_H = 150;
const BASE_Y = 124;
const PLOT_H = 110;
const BAR_W = 9;
const GROUP_W = 30;

/**
 * W6 (SE-W W5): R2 «تقرير الموسم للرعاة» — `/kitchen/seasons/:seasonId/report`,
 * `GET /api/kitchen/reports/season/{seasonId}` (`Kitchen.Reports.View`); prototype v3.5 `seaReport` / `sealetter`.
 * The summary with a daily servings chart (inline SVG, produced vs distributed), one section per sponsor, «طباعة خطاب
 * الشكر» per sponsor and «طباعة الكل» (A4, one letter per page, the API's `letter` text under the association header and
 * the signature line), and a «مجمَّد» badge when the report is read from the close-time snapshot.
 *
 * `?live=true` recomputes a frozen report and is Admin only (`Report.LiveNotPermitted`); whether the caller is Admin is
 * unknowable client-side, so the «مباشر» toggle shows only on a frozen report to a caller holding `Settings.Update`
 * (Admin's marker), and any error goes through `ErrorDisplayService`. Money fields are `null` without
 * `Kitchen.Costing.View`: hidden, never «0».
 */
@Component({
  selector: 'app-season-report-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsMetric, AmsPill, AmsPrintPage, NgTemplateOutlet],
  templateUrl: './season-report-page.html',
  styleUrls: ['../reports-production/report-common.scss', './season-report-page.scss'],
})
export class SeasonReportPage {
  private readonly api = inject(KitchenSeasonReportsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly route = inject(ActivatedRoute);
  private readonly permissions = inject(PermissionService);

  protected readonly money = money;
  protected readonly number = number;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly docStatusPill = docStatusPill;
  protected readonly enumLabel = enumLabel;
  protected readonly anyValue = anyValue;
  protected readonly chartHeight = CHART_H;
  protected readonly pledgeOf = (d: SeasonDeclaredRole) => d.pledgedAmount;
  protected readonly valueOf = (l: SeasonInKindLine) => l.value;
  protected readonly estOf = (l: SeasonPurchaseLine) => l.estimatedValue;
  protected readonly actOf = (l: SeasonPurchaseLine) => l.actualValue;
  protected readonly varOf = (l: SeasonPurchaseLine) => l.variance;

  private readonly paramMap = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  protected readonly seasonId = computed(() => this.paramMap().get('seasonId') ?? '');
  protected readonly live = signal(false);

  protected readonly report = safeRxResource<SeasonReport, { id: string; live: boolean } | undefined>({
    params: () => (this.seasonId() ? { id: this.seasonId(), live: this.live() } : undefined),
    stream: ({ params }) => this.api.season(params.id, params.live),
  });
  protected readonly data = computed(() => (this.report.hasValue() ? this.report.value() : null));
  protected readonly loadError = computed(() => {
    const error = this.report.error();
    if (!error) return null;
    return error instanceof HttpErrorResponse
      ? this.errorDisplay.messageFor(error)
      : 'حدث خطأ أثناء تحميل التقرير.';
  });

  /** A frozen report — or the live copy of one (it reads `isFrozen: false`), so the toggle stays to switch back. */
  protected readonly canLive = computed(
    () =>
      (this.live() || !!this.data()?.isFrozen) && this.permissions.has(SettingsPermissions.Update),
  );

  protected toggleLive(): void {
    this.live.update((v) => !v);
  }

  protected readonly lettersCount = computed(
    () => (this.data()?.sponsors ?? []).filter((s) => s.letter).length,
  );

  // ─── daily servings chart (right-to-left: the first day at the right) ─────────────────────────
  protected readonly chart = computed(() => {
    const daily = this.data()?.summary.daily ?? [];
    if (daily.length === 0) return null;
    const max = Math.max(1, ...daily.map((d) => Math.max(d.produced, d.distributed)));
    const width = Math.max(320, daily.length * GROUP_W + 20);
    const every = Math.max(1, Math.ceil(daily.length / 12));
    const scale = (v: number) => (v / max) * PLOT_H;
    const days: ChartDay[] = daily.map((d, i) => {
      const groupRight = width - 10 - i * GROUP_W;
      const label = formatDateOnly(d.date).slice(0, 5);
      const hp = scale(d.produced);
      const hd = scale(d.distributed);
      return {
        key: d.date,
        produced: {
          x: groupRight - 4 - BAR_W,
          y: BASE_Y - hp,
          h: hp,
          title: `${label} — أُنتج ${number(d.produced)}`,
        },
        distributed: {
          x: groupRight - 6 - 2 * BAR_W,
          y: BASE_Y - hd,
          h: hd,
          title: `${label} — صُرف ${number(d.distributed)}`,
        },
        labelX: groupRight - 5 - BAR_W,
        label: i % every === 0 ? label : null,
      };
    });
    return { width, max, days, baseY: BASE_Y, topY: BASE_Y - PLOT_H };
  });

  // ─── printing: the report, or the letters (one A4 page each) ──────────────────────────────────
  protected readonly lettersToPrint = signal<readonly SeasonSponsorBlock[]>([]);

  protected print(): void {
    this.lettersToPrint.set([]);
    setTimeout(() => window.print());
  }

  protected printLetter(sponsor: SeasonSponsorBlock): void {
    this.printLetters([sponsor]);
  }

  protected printAllLetters(): void {
    this.printLetters((this.data()?.sponsors ?? []).filter((s) => s.letter));
  }

  private printLetters(sponsors: readonly SeasonSponsorBlock[]): void {
    if (sponsors.length === 0) return;
    this.lettersToPrint.set(sponsors);
    // Let the letters region render before the print dialog opens, then return to the report.
    setTimeout(() => {
      window.print();
      this.lettersToPrint.set([]);
    });
  }
}
