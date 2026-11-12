import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { KitchenSeasonReportsApiService } from '@data/kitchen/kitchen-season-reports-api.service';
import type { ProductionPlanReport } from '@data/kitchen/models/kitchen-season-report.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsMetric } from '@ui/metric/metric';
import { AmsPill } from '@ui/pill/pill';
import { AmsPrintPage } from '@ui/print-page/print-page';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { anyValue } from './report-format';
import { safeRxResource } from '@util/safe-resource';

/**
 * W6 (SE-W W4): R1 plan-level «تقرير الخطة» — `/kitchen/plans/:planId/report`,
 * `GET /api/kitchen/reports/production-plan/{planId}` (`Kitchen.Reports.View`); prototype v3.5 `planRepBody`. One row per
 * order (its PO share; «أمر الشراء كاملًا» for pre-FIX-2 data; FIX-5 `batchMoney` / `moneyPerMeal` with «معدَّل» when
 * overridden) and the plan totals (each PO counted once). All-null money columns (no `Kitchen.Costing.View`) are hidden.
 */
@Component({
  selector: 'app-plan-report-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsMetric, AmsPill, AmsPrintPage, RouterLink],
  templateUrl: './plan-report-page.html',
  styleUrl: './report-common.scss',
})
export class PlanReportPage {
  private readonly api = inject(KitchenSeasonReportsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly route = inject(ActivatedRoute);

  protected readonly money = money;
  protected readonly number = number;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly docStatusPill = docStatusPill;

  private readonly paramMap = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  protected readonly planId = computed(() => this.paramMap().get('planId') ?? '');

  protected readonly report = safeRxResource<ProductionPlanReport, string | undefined>({
    params: () => this.planId() || undefined,
    stream: ({ params }) => this.api.productionPlan(params),
  });
  protected readonly data = computed(() => (this.report.hasValue() ? this.report.value() : null));
  protected readonly loadError = computed(() => {
    const error = this.report.error();
    if (!error) return null;
    return error instanceof HttpErrorResponse
      ? this.errorDisplay.messageFor(error)
      : 'حدث خطأ أثناء تحميل التقرير.';
  });

  protected readonly cols = computed(() => {
    const r = this.data();
    const rows = r?.orders ?? [];
    return {
      valuedCost: anyValue(rows, (o) => o.valuedCost) || r?.valuedCost != null,
      fullCost: anyValue(rows, (o) => o.estimatedFullCost) || r?.estimatedFullCost != null,
      moneyEstimated: anyValue(rows, (o) => o.moneyEstimated) || r?.moneyEstimated != null,
      moneyActual: anyValue(rows, (o) => o.moneyActual) || r?.moneyActual != null,
      stillNeeded: anyValue(rows, (o) => o.moneyStillNeeded) || r?.moneyStillNeeded != null,
      batchMoney: anyValue(rows, (o) => o.batchMoney),
      perMeal: anyValue(rows, (o) => o.moneyPerMeal),
    };
  });

  protected print(): void {
    window.print();
  }
}
