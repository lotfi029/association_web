import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { firstValueFrom, map } from 'rxjs';
import { withParsedBlobError } from '@core/http/blob-error';
import { type XlsxExportInfo, downloadXlsxFromCsv, fileNameFrom, saveBlob } from '@core/http/download';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { reportCategory } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { ReportQuery } from '@core/report/report-query';
import { KitchenReportsApiService } from '@data/kitchen/kitchen-reports-api.service';
import type { SeasonSummary } from '@data/kitchen/models/season.model';
import { ReferenceStore } from '@data/reference/reference-store';
import type { FieldOption } from '@ui/field/field';
import { AmsReportShell, ReportStatus } from '@ui/report-shell/report-shell';
import type { ReportFilterVm, ReportTableVm, ReportViewModel } from '@ui/report-shell/report-view-model';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';
import { KitchenReportCtx, KitchenReportDef, findKitchenReport } from './report-registry';

interface KitchenReportResult {
  readonly body: unknown;
  readonly total: number | null;
}

/**
 * KW7 (BRD §15) — the Kitchen V2 reports, one generic screen over `report-registry.ts`, hosted by the Reports hub
 * (`/reports?m=kitchen&r=<key>`). UIA-R adapter to `ams-report-shell`: filters in the URL (`f.<param>`, applied with «تطبيق»),
 * 1-based page on screen and 0-based on the wire with `X-Total-Count`. An object report (`distribution`, `expiry`) is several
 * tables and not paged. FIX-K4: a row report exports the server's own CSV (`?format=csv`, every row, Arabic headers) and the
 * Excel built from it — only with `Kitchen.Reports.Export` (the API checks it again before the query). Money is «—» without
 * `Kitchen.Costing.View`.
 */
@Component({
  selector: 'app-kitchen-kitchen-reports-page',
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
      [canExport]="canExport()"
      [exporting]="exporting()"
      [exportError]="exportError()"
      (exportCsv)="exportCsv()"
      (exportXlsx)="exportXlsx($event)"
    />
  `,
})
export class KitchenReportsPage {
  private readonly api = inject(KitchenReportsApiService);
  private readonly http = inject(HttpClient);
  protected readonly exporting = signal(false);
  protected readonly exportError = signal<string | null>(null);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly route = inject(ActivatedRoute);
  protected readonly permissions = inject(PermissionService);
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly category = reportCategory('kitchen');

  private readonly paramMap = toSignal(this.route.paramMap, { initialValue: this.route.snapshot.paramMap });
  private readonly queryMap = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  protected readonly reportKey = computed(() => this.paramMap().get('key') ?? this.queryMap().get('r') ?? 'missed');
  protected readonly report = computed(() => findKitchenReport(this.reportKey()));
  private readonly ctx = computed<KitchenReportCtx>(() => ({ referenceStore: this.referenceStore }));

  protected readonly query: ReportQuery = new ReportQuery({
    params: () => this.report()?.filters.map((f) => f.param) ?? [],
    total: () => this.totalCount(),
    linked: { kitchenId: ['seasonId'] },
  });

  /** The season picker: the applied kitchen's seasons (every season in scope with no kitchen), only with `Seasons.View`. */
  private readonly seasons = safeHttpResource<readonly SeasonSummary[]>(() => {
    if (!this.permissions.has(KitchenPermissions.Seasons.View)) return undefined;
    if (!this.report()?.filters.some((f) => f.kind === 'season')) return undefined;
    const kitchenId = this.query.values()['kitchenId'];
    return kitchenId ? `/api/kitchen/seasons?kitchenId=${kitchenId}` : '/api/kitchen/seasons';
  });

  private optionsFor(kind: string): readonly FieldOption[] {
    switch (kind) {
      case 'kitchen':
        return [
          { value: '', label: 'كل المطابخ' },
          ...[...this.referenceStore.kitchens().values()].map((k) => ({ value: k.id, label: k.nameAr })),
        ];
      case 'season':
        return [
          { value: '', label: 'كل المواسم' },
          ...(this.seasons.hasValue() ? this.seasons.value() : []).map((s) => ({
            value: s.id,
            label: s.kitchenNameAr && !this.query.values()['kitchenId'] ? `${s.nameAr} — ${s.kitchenNameAr}` : s.nameAr,
          })),
        ];
      case 'meal':
        return [
          { value: '', label: 'كل الوجبات' },
          ...[...this.referenceStore.meals().values()].map((m) => ({ value: m.id, label: m.nameAr })),
        ];
      default:
        return [];
    }
  }

  private readonly filterVms = computed<readonly ReportFilterVm[]>(() =>
    (this.report()?.filters ?? []).map((f) => {
      if (f.kind === 'date') {
        return { param: f.param, label: f.label, required: !!f.required, kind: 'date', display: (v: string) => (v ? formatDateOnly(v) : '—') };
      }
      if (f.kind === 'number') {
        return { param: f.param, label: f.label, required: !!f.required, kind: 'number', display: (v: string) => v || '—' };
      }
      const options = this.optionsFor(f.kind);
      return {
        param: f.param,
        label: f.label,
        required: !!f.required,
        kind: 'select',
        options,
        display: (v: string) => options.find((o) => o.value === v)?.label ?? '—',
        visible: f.kind !== 'season' || this.permissions.has(KitchenPermissions.Seasons.View),
      };
    }),
  );

  /** FIX-K4: row reports only (an object report has no CSV), and only with Kitchen.Reports.Export. */
  protected readonly canExport = computed(
    () => !!this.report()?.columns && this.permissions.has(KitchenPermissions.Reports.Export) && this.canRun(),
  );

  protected exportCsv(): Promise<void> {
    return this.export(null);
  }

  protected exportXlsx(info: XlsxExportInfo): Promise<void> {
    return this.export(info);
  }

  private async export(xlsx: XlsxExportInfo | null): Promise<void> {
    const def = this.report();
    if (!def || !this.canExport()) return;
    this.exporting.set(true);
    this.exportError.set(null);
    try {
      const res = await firstValueFrom(this.api.csv(def.route, this.requestParams(def)));
      const blob = res.body ?? new Blob([]);
      if (xlsx) {
        const text = await blob.text();
        const csv = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text; // the server's UTF-8 BOM
        await downloadXlsxFromCsv(this.http, csv, { ...xlsx, fileName: def.route });
      } else {
        saveBlob(blob, fileNameFrom(res.headers.get('Content-Disposition')) ?? `${def.route}.csv`);
      }
    } catch (raw: unknown) {
      const error = await withParsedBlobError(raw);
      this.exportError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ أثناء التصدير.');
    } finally {
      this.exporting.set(false);
    }
  }

  protected readonly canRun = computed(() => {
    const def = this.report();
    if (!def || !this.permissions.has(def.permission)) return false;
    const applied = this.query.applied();
    return def.requires.every((p) => !!applied[p]);
  });

  private requestParams(def: KitchenReportDef): Record<string, string | number> {
    const applied = this.query.applied();
    const params: Record<string, string | number> = {};
    if (def.columns) {
      const page = this.query.wirePage();
      for (const [k, v] of Object.entries(page)) params[k] = v;
    }
    for (const f of def.filters) {
      const raw = applied[f.param];
      if (raw) params[f.param] = f.kind === 'number' ? Math.max(0, Math.trunc(Number(raw)) || 0) : raw; // the API binds whole numbers (int?)
    }
    return params;
  }

  protected readonly result = safeRxResource<KitchenReportResult, { def: KitchenReportDef; params: Record<string, string | number> } | undefined>({
    params: () => {
      const def = this.report();
      if (!def || !this.canRun()) return undefined;
      return { def, params: this.requestParams(def) };
    },
    stream: ({ params }) =>
      this.api
        .rows<unknown>(params.def.route, params.params)
        .pipe(map((response) => ({ body: response.body, total: KitchenReportsApiService.total(response) }))),
  });

  protected readonly resultError = computed(() => {
    const error = this.result.error();
    if (!error) return null;
    return error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ أثناء تحميل التقرير.';
  });

  private readonly body = computed<unknown>(() => (this.result.hasValue() ? this.result.value().body : null));

  protected readonly totalCount = computed(() => {
    if (!this.result.hasValue()) return 0;
    const v = this.result.value();
    return v.total ?? (Array.isArray(v.body) ? v.body.length : 0);
  });

  constructor() {
    // R1: the planning history names its employees through the kitchen lookups.
    effect(() => {
      const body = this.body();
      if (this.report()?.key !== 'planning-history' || !Array.isArray(body)) return;
      const ids = [...new Set((body as { employeeId: string | null }[]).map((r) => r.employeeId).filter((id): id is string => !!id))];
      if (ids.length > 0) this.referenceStore.resolveEmployeeNames(ids);
    });
  }

  protected readonly status = computed<ReportStatus>(() => {
    if (!this.canRun()) return 'idle';
    if (this.result.error()) return 'error';
    if (this.result.hasValue()) return 'ready';
    return 'loading';
  });

  private readonly tables = computed<readonly ReportTableVm[]>(() => {
    const def = this.report();
    if (!def) return [];
    const ctx = this.ctx();
    const body = this.body();
    if (def.tables) {
      return def.tables.map((t) => ({
        title: t.title,
        columns: t.columns.map((c) => ({ key: c.key, label: c.label })),
        rows: body ? t.rows(body) : [],
        cellText: (row: unknown, key: string) => t.columns.find((c) => c.key === key)?.value(row, ctx) ?? '',
        empty: 'لا توجد بيانات مطابقة.',
      }));
    }
    const columns = def.columns ?? [];
    return [
      {
        columns: columns.map((c) => ({ key: c.key, label: c.label })),
        rows: Array.isArray(body) ? body : [],
        cellText: (row: unknown, key: string) => columns.find((c) => c.key === key)?.value(row, ctx) ?? '',
        empty: 'لا توجد بيانات مطابقة.',
      },
    ];
  });

  protected readonly vm = computed<ReportViewModel>(() => {
    const def = this.report();
    const body = this.body();
    return {
      key: def?.key ?? this.reportKey(),
      title: def?.label ?? 'التقارير',
      description: def?.description ?? '',
      filters: this.filterVms(),
      metrics: def?.metrics && body ? def.metrics(body) : undefined,
      tables: this.tables(),
      totalCount: def?.columns ? this.totalCount() : undefined,
    };
  });
}
