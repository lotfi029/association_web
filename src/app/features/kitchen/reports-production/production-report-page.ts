import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { formatDateOnly, formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number, qty } from '@core/format/format';
import { costSplit, hasMoney } from '@data/kitchen/models/production-extra.model';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenSeasonReportsApiService } from '@data/kitchen/kitchen-season-reports-api.service';
import type {
  DocumentRef,
  ProductionReport,
  ProductionReportCsvSection,
  ProductionTimelineEvent,
} from '@data/kitchen/models/kitchen-season-report.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsMetric } from '@ui/metric/metric';
import { AmsPill } from '@ui/pill/pill';
import { AmsPrintPage } from '@ui/print-page/print-page';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { enumLabel } from '@util/enum-labels';
import {
  anyValue,
  arabicNote,
  batchLabel,
  documentKindLabel,
  hours,
  percent,
} from './report-format';
import { safeRxResource } from '@util/safe-resource';

const CSV_SECTIONS: readonly FieldOption[] = [
  { value: 'quantities', label: 'الكميات' },
  { value: 'ingredients', label: 'المكوّنات' },
  { value: 'cost', label: 'التكلفة' },
  { value: 'money', label: 'المال وأوامر الشراء' },
  { value: 'timeline', label: 'الخط الزمني' },
  { value: 'people', label: 'الأشخاص' },
  { value: 'documents', label: 'المستندات' },
];

/**
 * W6 (SE-W W4): R1 «تقرير الإنتاج» — `/kitchen/production/:orderId/report`, `GET /api/kitchen/reports/production/{orderId}`
 * (`Kitchen.Reports.View`). Sections 1–8 as cards (prototype v3.5 `prodRepBody`, extended to the API's full report):
 * header, quantities, ingredients (planned vs actual + consumed batches), cost (+ the FIX-5 meal cost), money (PO lines),
 * timeline with durations, people, documents. «طباعة» prints the `ams-print-page` region (A4); «تصدير CSV» downloads
 * one F8 section (`Kitchen.Reports.Export`). Money fields are `null` without `Kitchen.Costing.View`: a null field or an
 * all-null column is hidden, never shown as «0».
 */
@Component({
  selector: 'app-production-report-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsMetric, AmsPill, AmsPrintPage, RouterLink],
  templateUrl: './production-report-page.html',
  styleUrl: './report-common.scss',
})
export class ProductionReportPage {
  private readonly api = inject(KitchenSeasonReportsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly route = inject(ActivatedRoute);
  protected readonly permissions = inject(PermissionService);

  protected readonly money = money;
  protected readonly number = number;
  protected readonly qty = qty;
  protected readonly hours = hours;
  protected readonly percent = percent;
  protected readonly batchLabel = batchLabel;
  protected readonly arabicNote = arabicNote;
  protected readonly documentKindLabel = documentKindLabel;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly docStatusPill = docStatusPill;
  protected readonly enumLabel = enumLabel;
  protected readonly costSplit = costSplit;
  protected readonly hasMoney = hasMoney;
  protected readonly csvSections = CSV_SECTIONS;

  private readonly paramMap = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  protected readonly orderId = computed(() => this.paramMap().get('orderId') ?? '');

  protected readonly report = safeRxResource<ProductionReport, string | undefined>({
    params: () => this.orderId() || undefined,
    stream: ({ params }) => this.api.production(params),
  });
  protected readonly data = computed(() => (this.report.hasValue() ? this.report.value() : null));
  protected readonly loadError = computed(() => {
    const error = this.report.error();
    if (!error) return null;
    return error instanceof HttpErrorResponse
      ? this.errorDisplay.messageFor(error)
      : 'حدث خطأ أثناء تحميل التقرير.';
  });

  // ─── hidden-when-null money columns ────────────────────────────────────────────────────────────
  protected readonly cols = computed(() => {
    const r = this.data();
    if (!r) return null;
    const cost = r.cost.lines;
    const m = r.money.lines;
    return {
      batchValue: r.ingredients.some((i) => anyValue(i.batches, (b) => b.unitValue)),
      valuedCost: anyValue(cost, (l) => l.valuedCost),
      estUnit: anyValue(cost, (l) => l.estimatedUnitCost),
      estValue: anyValue(cost, (l) => l.estimatedValue),
      moneyEstUnit: anyValue(m, (l) => l.estimatedUnitCost),
      moneyBudgeted: anyValue(m, (l) => l.budgeted ?? l.estimatedValue),
      moneyActUnit: anyValue(m, (l) => l.actualUnitValue),
      moneyActual: anyValue(m, (l) => l.actualValue),
      moneyVariance: anyValue(m, (l) => l.variance ?? l.difference),
    };
  });

  protected readonly documents = computed<readonly DocumentRef[]>(() => {
    const d = this.data()?.documents;
    if (!d) return [];
    return [
      ...d.requests,
      ...d.deliveries,
      ...d.purchaseOrders,
      ...d.receipts,
      ...(d.mealBatch ? [d.mealBatch] : []),
      ...d.distributions,
    ];
  });

  protected namesOf(people: readonly { readonly nameAr: string }[]): string {
    return people.length ? people.map((p) => p.nameAr).join('، ') : '—';
  }

  /** A timeline step's detail: a status move «من ← إلى», or a request's purpose. */
  protected eventDetail(e: ProductionTimelineEvent): string {
    if (e.kind === 'Status') {
      const to = docStatusPill(e.toStatus ?? '').label;
      return e.fromStatus ? `${docStatusPill(e.fromStatus).label} ← ${to}` : to;
    }
    if (e.kind === 'RequestSubmitted' && e.toStatus)
      return enumLabel('materialRequestPurpose', e.toStatus);
    return '';
  }

  // ─── print / CSV ───────────────────────────────────────────────────────────────────────────────
  protected print(): void {
    window.print();
  }

  protected readonly canExport = computed(() =>
    this.permissions.has(KitchenPermissions.Reports.Export),
  );
  protected readonly csvSection = signal<ProductionReportCsvSection>('quantities');
  protected readonly exporting = signal(false);
  protected readonly exportError = signal<string | null>(null);

  protected async exportCsv(): Promise<void> {
    const r = this.data();
    if (!r) return;
    this.exporting.set(true);
    this.exportError.set(null);
    try {
      await this.api.downloadProductionCsv(
        r.header.orderId,
        this.csvSection(),
        r.header.orderNumber,
      );
    } catch (error: unknown) {
      this.exportError.set(
        error instanceof HttpErrorResponse
          ? this.errorDisplay.messageFor(error)
          : 'حدث خطأ أثناء التصدير.',
      );
    } finally {
      this.exporting.set(false);
    }
  }
}
