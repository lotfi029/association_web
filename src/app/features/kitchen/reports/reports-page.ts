import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { reportCategory } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { ReportQuery } from '@core/report/report-query';
import { downloadCsv, toCsv } from '@core/csv/csv';
import { KitchenReportsApiService } from '@data/kitchen/kitchen-reports-api.service';
import { KitchenSeasonReportsApiService } from '@data/kitchen/kitchen-season-reports-api.service';
import { ProductionExtrasApiService } from '@data/kitchen/production-extras-api.service';
import type { KitchenReportPage } from '@data/kitchen/models/kitchen-report.model';
import { ReferenceStore } from '@data/reference/reference-store';
import type { FieldOption } from '@ui/field/field';
import { AmsReportShell, ReportStatus } from '@ui/report-shell/report-shell';
import type { ReportFilterVm, ReportViewModel } from '@ui/report-shell/report-view-model';
import { enumOptions } from '@util/enum-labels';
import { KitchenReportCtx, KitchenReportDef, findKitchenReport } from './report-registry';
import { safeRxResource } from '@util/safe-resource';

const MODE_OPTIONS: readonly FieldOption[] = [
  { value: '', label: 'كل الأنواع' },
  { value: 'Beneficiaries', label: 'مستفيدون' },
  { value: 'Bulk', label: 'جماعي' },
];

/** M8 — the kitchen reports (K10; W6 «الوجبات حسب الراعي»; KXW-4 the extras), one generic screen over
 * `report-registry.ts`. UIA-R: an adapter from the registry to `ams-report-shell` — the inventory screen's shape: filters
 * in the URL (`f.<param>`), 1-based page on screen and 0-based on the wire, the CSV loop (or the server's own CSV,
 * W13) unchanged. The extras report's totals line is a note (`data-testid="report-summary"`). */
@Component({
  selector: 'app-kitchen-reports-page',
  imports: [AmsReportShell],
  template: `
    <ams-report-shell
      [vm]="vm()"
      [query]="query"
      [status]="status()"
      [error]="resultError()"
      [moduleId]="category.id"
      [moduleLabel]="category.label"
      [icon]="category.icon"
      [canExport]="permissions.has(KitchenPermissions.Reports.Export)"
      [exporting]="exporting()"
      [exportProgress]="exportProgress()"
      [exportError]="exportError()"
      (exportCsv)="exportCsv()"
    />
  `,
})
export class KitchenReportsPage {
  private readonly api = inject(KitchenReportsApiService);
  private readonly seasonApi = inject(KitchenSeasonReportsApiService);
  private readonly extrasApi = inject(ProductionExtrasApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly route = inject(ActivatedRoute);
  protected readonly permissions = inject(PermissionService);
  protected readonly KitchenPermissions = KitchenPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly category = reportCategory('kitchen');

  private readonly paramMap = toSignal(this.route.paramMap, { initialValue: this.route.snapshot.paramMap });
  private readonly queryMap = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  /** Hosted by the Reports hub (`/reports?m=kitchen&r=<key>`); `:key` is the pre-v2 `/kitchen/reports/:key` form. */
  protected readonly reportKey = computed(() => this.paramMap().get('key') ?? this.queryMap().get('r') ?? 'stock');
  protected readonly report = computed(() => findKitchenReport(this.reportKey()));

  protected readonly ctx = computed<KitchenReportCtx>(() => ({ referenceStore: this.referenceStore }));

  private readonly kitchenOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل المطابخ' },
    ...[...this.referenceStore.kitchens().values()].map((k) => ({ value: k.id, label: k.nameAr })),
  ]);
  private readonly productOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الأصناف' },
    ...[...this.referenceStore.products().values()].map((p) => ({ value: p.id, label: p.nameAr })),
  ]);
  private readonly mealOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الوجبات' },
    ...[...this.referenceStore.meals().values()].map((m) => ({ value: m.id, label: m.nameAr })),
  ]);
  private readonly beneficiaryOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل المستفيدين' },
    ...[...this.referenceStore.beneficiaries().values()].map((b) => ({ value: b.id, label: b.fullNameAr })),
  ]);

  private optionsFor(kind: string): readonly FieldOption[] {
    switch (kind) {
      case 'kitchen':
        return this.kitchenOptions();
      case 'product':
        return this.productOptions();
      case 'meal':
        return this.mealOptions();
      case 'beneficiary':
        return this.beneficiaryOptions();
      case 'mealDistributionMode':
        return MODE_OPTIONS;
      case 'extraReason':
        return [{ value: '', label: 'كل الأسباب' }, ...enumOptions('extraReason')];
      case 'extraCharge':
        return [{ value: '', label: 'الكل' }, ...enumOptions('extraCharge')];
      default:
        return [];
    }
  }

  protected readonly query: ReportQuery = new ReportQuery({
    params: () => this.report()?.filters.map((f) => f.param) ?? [],
    total: () => this.totalCount(),
  });

  private readonly filterVms = computed<readonly ReportFilterVm[]>(() =>
    (this.report()?.filters ?? []).map((f) => {
      if (f.kind === 'date') {
        return { param: f.param, label: f.label, required: false, kind: 'date', display: (v: string) => (v ? formatDateOnly(v) : '—') };
      }
      const options = this.optionsFor(f.kind);
      return {
        param: f.param,
        label: f.label,
        required: false,
        kind: 'select',
        options,
        display: (v: string) => options.find((o) => o.value === v)?.label ?? '—',
      };
    }),
  );

  private buildRequestParams(def: KitchenReportDef, paged: boolean): Record<string, unknown> {
    const applied = this.query.applied();
    const params: Record<string, unknown> = paged ? { ...this.query.wirePage() } : {};
    for (const f of def.filters) {
      const raw = applied[f.param];
      if (raw) params[f.param] = raw;
    }
    return params;
  }

  protected readonly result = safeRxResource<KitchenReportPage<unknown>, { def: KitchenReportDef; params: Record<string, unknown> } | undefined>({
    params: () => {
      const def = this.report();
      if (!def) return undefined;
      return { def, params: this.buildRequestParams(def, true) };
    },
    stream: ({ params }) => params.def.fetch(this.api, params.params, this.seasonApi, this.extrasApi),
  });

  /** M9 F10/R11: `.value()` throws in the error state, so every read is guarded by `hasValue()` first. */
  protected readonly resultError = computed(() => {
    const error = this.result.error();
    if (!error) return null;
    return error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ أثناء تحميل التقرير.';
  });
  protected readonly items = computed<readonly unknown[]>(() => (this.result.hasValue() ? this.result.value().items : []));
  protected readonly totalCount = computed(() => (this.result.hasValue() ? this.result.value().totalCount : 0));
  /** KXW-4: the extras report's totals line (the API's totals over the whole filter, not one page). */
  private readonly summary = computed(() => {
    const def = this.report();
    return def?.summary && this.result.hasValue() ? def.summary(this.result.value()) : null;
  });

  /** W12: a caller without the whole product / beneficiary / employee lists (e.g. Cook) gets the names of the rows on
   * screen through the ReferenceStore's `?ids=` lookups — never a raw id in a cell. */
  private readonly resolveRowNames = effect(() => {
    const ids = { productId: new Set<string>(), familyId: new Set<string>(), employeeId: new Set<string>() };
    for (const row of this.items()) {
      const r = row as Record<string, unknown>;
      for (const key of Object.keys(ids) as (keyof typeof ids)[]) if (typeof r[key] === 'string') ids[key].add(r[key]);
    }
    if (ids.productId.size) this.referenceStore.resolveProducts([...ids.productId]);
    if (ids.familyId.size) this.referenceStore.resolveBeneficiaries([...ids.familyId]);
    if (ids.employeeId.size) this.referenceStore.resolveEmployeeNames([...ids.employeeId]);
  });

  protected readonly status = computed<ReportStatus>(() => {
    if (!this.report()) return 'idle';
    if (this.result.error()) return 'error';
    if (this.result.hasValue()) return 'ready';
    return 'loading';
  });

  private readonly cellText = (row: unknown, key: string): string => {
    const col = this.report()?.columns.find((c) => c.key === key);
    return col ? col.value(row, this.ctx()) : '';
  };

  /** No kitchen report sends totals for tiles; the extras report's totals line is its note (UIA-R [V10]). */
  protected readonly vm = computed<ReportViewModel>(() => {
    const def = this.report();
    const summary = this.summary();
    return {
      key: def?.key ?? this.reportKey(),
      title: def?.label ?? 'تقارير المطبخ',
      description: def?.description ?? '',
      filters: this.filterVms(),
      tables: [
        {
          columns: (def?.columns ?? []).map((c) => ({ key: c.key, label: c.label })),
          rows: this.items(),
          cellText: this.cellText,
          empty: 'لا توجد بيانات مطابقة.',
        },
      ],
      notes: summary ? [summary] : [],
      totalCount: def ? this.totalCount() : undefined,
      printable: def?.printable,
    };
  });

  protected readonly exporting = signal(false);
  protected readonly exportError = signal<string | null>(null);
  protected readonly exportProgress = signal<{ readonly loaded: number; readonly total: number } | null>(null);

  /** M9 F11/R12 — the inventory screen's loop (every kitchen report is paged), or the server's own CSV (W13). Applied
   * filters only. */
  protected async exportCsv(): Promise<void> {
    const def = this.report();
    if (!def || !this.permissions.has(KitchenPermissions.Reports.Export)) return;
    this.exporting.set(true);
    this.exportError.set(null);
    this.exportProgress.set(null);
    try {
      if (def.serverCsv) {
        await def.serverCsv(this.extrasApi, this.buildRequestParams(def, true));
        return;
      }
      const rows: unknown[] = [];
      let page = 0;
      let total = Infinity;
      while (rows.length < total) {
        const params = { ...this.buildRequestParams(def, false), page, pageSize: 5000, export: true };
        const data = await firstValueFrom(def.fetch(this.api, params, this.seasonApi, this.extrasApi));
        total = data.totalCount;
        rows.push(...data.items);
        this.exportProgress.set({ loaded: rows.length, total });
        if (data.items.length === 0) break;
        page += 1;
      }
      const csv = toCsv(
        rows,
        def.columns.map((c) => ({ header: c.label, value: (r: unknown) => (c.csvValue ? c.csvValue(r, this.ctx()) : c.value(r, this.ctx())) })),
      );
      downloadCsv(`${def.key}.csv`, csv);
    } catch (error: unknown) {
      this.exportError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ أثناء التصدير.');
    } finally {
      this.exporting.set(false);
      this.exportProgress.set(null);
    }
  }
}
