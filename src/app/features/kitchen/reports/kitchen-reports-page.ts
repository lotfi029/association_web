import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { firstValueFrom, map } from 'rxjs';
import { downloadCsv } from '@core/csv/csv';
import { withParsedBlobError } from '@core/http/blob-error';
import { type XlsxExportInfo, downloadXlsxFromCsv, fileNameFrom, saveBlob } from '@core/http/download';
import { formatDateOnly, formatDateRange } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { reportCategory } from '@core/nav/ia';
import { injectRecordOpener } from '@core/nav/record-window';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { ReportQuery } from '@core/report/report-query';
import { KitchenReportsApiService } from '@data/kitchen/kitchen-reports-api.service';
import { KitchenLookupsApiService } from '@data/kitchen/kitchen-lookups-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import type { FieldOption } from '@ui/field/field';
import { AmsReportShell, ReportStatus } from '@ui/report-shell/report-shell';
import { readAllRows } from '@ui/report-shell/read-all-rows';
import { reportCell, sortKeysOf } from '@ui/report-shell/report-column';
import type { ReportFilterVm, ReportLinkVm, ReportSectionVm, ReportTableVm, ReportViewModel } from '@ui/report-shell/report-view-model';
import { AmsSegmented } from '@ui/segmented/segmented';
import { safeRxResource } from '@util/safe-resource';
import { OVERVIEW_PRESETS, OVERVIEW_REPORT, type OverviewPreset, overviewRange } from './overview-report';
import { KitchenReportColumnDef, KitchenReportCtx, KitchenReportDef, KitchenReportTableDef, findKitchenReport, mayRunKitchenReport } from './report-registry';
import { sectionsCsv } from './sections-csv';

interface KitchenReportResult {
  readonly body: unknown;
  readonly total: number | null;
}

/**
 * KW7 (BRD §15) — the Kitchen V2 reports, one generic screen over `report-registry.ts`, hosted by the Reports hub
 * (`/reports?m=kitchen&r=<key>`). UIA-R adapter to `ams-report-shell`: filters in the URL (`f.<param>`, applied as they change),
 * 1-based page on screen and 0-based on the wire with `X-Total-Count`. An object report (`distribution`, `expiry`) is several
 * tables and not paged, and so is `overview` («ملخص المطبخ»), which comes in sections and has a guard of its own: whoever holds
 * only that sees no other report. Its CSV is made here, from the cells on screen. FIX-K4: a row report exports the server's own CSV
 * (`?format=csv`, every row, Arabic headers) and the Excel built from it — only with `Kitchen.Reports.Export` (the API checks it
 * again before the query). Money is «—» without `Kitchen.Costing.View`.
 */
@Component({
  selector: 'app-kitchen-kitchen-reports-page',
  imports: [AmsReportShell, AmsSegmented],
  template: `
    <ams-report-shell
      [vm]="vm()"
      [query]="query"
      [status]="status()"
      [error]="resultError()"
      [blocked]="blocked()"
      [basis]="basis()"
      [moduleId]="category.id"
      [moduleLabel]="category.label"
      [icon]="category.icon"
      [canExport]="canExport()"
      [exporting]="exporting()"
      [exportError]="exportError()"
      [readAll]="readAll"
      (exportCsv)="exportCsv()"
      (exportXlsx)="exportXlsx($event)"
    >
      @if (preset() !== null) {
        <ams-segmented reportPeriod label="الفترة" [options]="presets" [value]="preset() ?? ''" (valueChange)="pickPreset($event)" data-testid="report-preset" />
      }
    </ams-report-shell>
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
  protected readonly reportKey = computed(() => this.paramMap().get('key') ?? this.queryMap().get('r') ?? 'production-cost');
  protected readonly report = computed(() => findKitchenReport(this.reportKey()));
  private readonly ctx = computed<KitchenReportCtx>(() => ({ referenceStore: this.referenceStore }));

  protected readonly query: ReportQuery = new ReportQuery({
    report: () => this.reportKey(),
    params: () => this.report()?.filters.map((f) => f.param) ?? [],
    defaultFor: (param) => this.filter(param)?.default?.() ?? '',
    varies: (param) => !!this.filter(param)?.default,
    total: () => this.totalCount(),
    sortKeys: () => sortKeysOf(this.report(), (p) => this.permissions.has(p)),
  });
  private filter(param: string) {
    return this.report()?.filters.find((f) => f.param === param);
  }

  // ─── the ready periods of «ملخص المطبخ» ────────────────────────────────────────────────────────────────────────────
  protected readonly presets = OVERVIEW_PRESETS;
  /** The ready period on screen; '' for one typed by hand; null on a report that has none. */
  protected readonly preset = computed(() => {
    if (this.report() !== OVERVIEW_REPORT || !this.allowed()) return null;
    const { from, to } = this.query.values();
    return OVERVIEW_PRESETS.find((p) => {
      const range = overviewRange(p.value);
      return range.from === from && range.to === to;
    })?.value ?? '';
  });
  protected pickPreset(value: string): void {
    const range = overviewRange(value as OverviewPreset);
    // One write to the address, so the report is asked for once.
    this.query.type('from', range.from);
    this.query.type('to', range.to);
    this.query.set('groupBy', OVERVIEW_PRESETS.find((p) => p.value === value)?.groupBy ?? 'day');
  }

  /** The tab also opens for who may run only one of its reports, so each is asked about here. */
  protected readonly allowed = computed(() => {
    const def = this.report();
    return !!def && mayRunKitchenReport(def, (p) => this.permissions.has(p));
  });
  protected readonly blocked = computed(() => {
    const def = this.report();
    if (def && !this.allowed()) return 'هذا التقرير لمن يملك صلاحية عرضه.';
    return def && def.requires.every((p) => !!this.query.applied()[p]) ? this.problem() : null;
  });
  private readonly problem = computed(() => this.report()?.problem?.(this.query.applied()) ?? null);
  /** What the API answered for: it shortens a period that ends after today. */
  private readonly answered = computed(() => {
    const body = this.body();
    return body ? (this.report()?.period?.(body) ?? null) : null;
  });
  protected readonly basis = computed(() => {
    const period = this.answered();
    return period ? `أرقام الفترة: ${formatDateRange(period.from, period.to)}` : null;
  });

  private readonly lookups = inject(KitchenLookupsApiService);
  /** Only for a report on screen that asks for it: who runs the summary alone may not read them. */
  private readonly asks = (kind: string) => (this.allowed() && this.report()?.filters.some((f) => f.kind === kind) ? true : undefined);
  private readonly funds = safeRxResource({ params: () => this.asks('fund'), stream: () => this.lookups.funds() });
  private readonly warehouses = safeRxResource({ params: () => this.asks('warehouse'), stream: () => this.lookups.warehouses('All') });

  private optionsFor(kind: string): readonly FieldOption[] {
    switch (kind) {
      case 'fund':
        return [
          { value: '', label: 'كل الصناديق' },
          ...(this.funds.hasValue() ? this.funds.value() : []).map((f) => ({ value: f.id, label: f.nameAr })),
        ];
      case 'warehouse':
        return [
          { value: '', label: 'كل المخازن' },
          ...(this.warehouses.hasValue() ? this.warehouses.value() : []).map((w) => ({ value: w.id, label: w.nameAr })),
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
    (this.allowed() ? (this.report()?.filters ?? []) : []).map((f) => {
      if (f.kind === 'date') {
        // The paper and the sheet name the days the figures cover.
        const day = f.param === 'from' || f.param === 'to' ? this.answered()?.[f.param] : undefined;
        return { param: f.param, label: f.label, required: !!f.required, kind: 'date', display: (v: string) => formatDateOnly(day ?? v) };
      }
      if (f.kind === 'number') {
        return { param: f.param, label: f.label, required: !!f.required, kind: 'number', display: (v: string) => v || '—' };
      }
      const options = f.options ?? this.optionsFor(f.kind);
      return {
        param: f.param,
        label: f.label,
        required: !!f.required,
        kind: 'select',
        options,
        display: (v: string) => options.find((o) => o.value === v)?.label ?? '—',
      };
    }),
  );

  /** FIX-K4: row reports, whose CSV is the server's, and the summary, whose CSV is made here; only with Kitchen.Reports.Export. */
  protected readonly canExport = computed(
    () => (!!this.report()?.columns || !!this.report()?.sections) && this.permissions.has(KitchenPermissions.Reports.Export) && this.canRun(),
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
      if (def.sections) {
        const csv = sectionsCsv(this.sections());
        if (xlsx) await downloadXlsxFromCsv(this.http, csv, { ...xlsx, fileName: def.route });
        else downloadCsv(`${def.route}.csv`, csv);
        return;
      }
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
    if (!def || !this.allowed()) return false;
    const applied = this.query.applied();
    return def.requires.every((p) => !!applied[p]) && !this.problem();
  });

  /** The filters, the page and the sort, for the rows on screen, the files and the paper alike (those set their own page). */
  private requestParams(def: KitchenReportDef): Record<string, string | number> {
    const applied = this.query.applied();
    const params: Record<string, string | number> = def.columns ? { ...this.query.wirePage(), ...this.query.wireSort() } : {};
    for (const f of def.filters) {
      const raw = applied[f.param];
      if (raw) params[f.param] = f.kind === 'number' ? Math.max(0, Math.trunc(Number(raw)) || 0) : raw; // the API binds whole numbers (int?)
    }
    return params;
  }

  protected readonly result = safeRxResource<KitchenReportResult, { def: KitchenReportDef; params: Record<string, string | number> } | undefined>({
    params: () => {
      const def = this.report();
      if (!def || !this.canRun() || (def.columns && !this.query.sizeReady())) return undefined;
      return { def, params: this.requestParams(def) };
    },
    stream: ({ params }) =>
      this.api
        .rows<unknown>(params.def.route, params.params)
        .pipe(map((response) => ({ body: response.body, total: KitchenReportsApiService.total(response) }))),
  });

  protected readonly resultError = computed(() => {
    const error = this.result.error();
    return error ? this.messageOf(error) : null;
  });
  private messageOf(error: unknown): string {
    return error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ أثناء تحميل التقرير.';
  }

  private readonly body = computed<unknown>(() => (this.result.hasValue() ? this.result.value().body : null));

  protected readonly totalCount = computed(() => {
    if (!this.result.hasValue()) return 0;
    const v = this.result.value();
    return v.total ?? (Array.isArray(v.body) ? v.body.length : 0);
  });

  protected readonly status = computed<ReportStatus>(() => {
    if (!this.canRun()) return 'idle';
    if (this.result.error()) return 'error';
    if (this.result.hasValue()) return 'ready';
    return 'loading';
  });

  private readonly openerOf = injectRecordOpener();
  /** The columns with what each cell shows and sorts by. */
  private columnsVm(columns: readonly KitchenReportColumnDef<unknown>[]): Pick<ReportTableVm, 'columns' | 'cell' | 'sortValue'> {
    const ctx = this.ctx();
    const col = (key: string) => columns.find((c) => c.key === key);
    return {
      columns: columns.map((c) => ({ key: c.key, label: c.label })),
      cell: (row, key) => reportCell(col(key), row, ctx, (record) => this.openerOf(record, () => void this.result.reload())),
      sortValue: (row, key) => {
        const c = col(key);
        return c?.sort ? c.sort(row) : c?.value(row, ctx);
      },
    };
  }

  private tableVm(t: KitchenReportTableDef, body: unknown): ReportTableVm {
    return {
      title: t.title,
      ...this.columnsVm(t.columns),
      rows: body ? t.rows(body) : [],
      footer: body ? t.footer?.(body) : undefined,
      empty: t.empty ?? 'لا توجد بيانات مطابقة.',
      link: this.linkVm(t.link),
    };
  }

  /** None for who may not run the report it leads to. */
  private linkVm(link: KitchenReportTableDef['link']): ReportLinkVm | undefined {
    const def = link && findKitchenReport(link.report);
    if (!def || !mayRunKitchenReport(def, (p) => this.permissions.has(p))) return undefined;
    return { label: link.label, path: '/reports', query: { m: this.category.id, r: def.key } };
  }

  private readonly sections = computed<readonly ReportSectionVm[]>(() => {
    const body = this.body();
    if (!body) return [];
    return (this.report()?.sections ?? []).map((s) => ({
      key: s.key,
      title: s.title,
      metrics: s.metrics?.(body),
      notes: s.notes?.(body),
      tables: s.tables.filter((t) => t.when?.(body) ?? true).map((t) => this.tableVm(t, body)),
    }));
  });

  private readonly tables = computed<readonly ReportTableVm[]>(() => {
    const def = this.report();
    if (!def || def.sections) return [];
    const body = this.body();
    if (def.tables) return def.tables.map((t) => this.tableVm(t, body));
    return [
      {
        ...this.columnsVm(def.columns ?? []),
        rows: Array.isArray(body) ? body : [],
        empty: 'لا توجد بيانات مطابقة.',
      },
    ];
  });

  /** Every row for the paper (a row report; an object report is not paged). */
  protected readonly readAll = readAllRows(
    () => {
      const def = this.report();
      if (!def || !this.canRun()) return null;
      const params = this.requestParams(def);
      return {
        table: this.tables()[0],
        firstPage: 0,
        fetchPage: async (page, pageSize) => {
          const response = await firstValueFrom(this.api.rows<readonly unknown[]>(def.route, { ...params, page, pageSize }));
          const rows = response.body ?? [];
          return { items: rows, totalCount: KitchenReportsApiService.total(response) ?? rows.length };
        },
      };
    },
    (error) => this.messageOf(error),
  );

  protected readonly vm = computed<ReportViewModel>(() => {
    const def = this.report();
    const body = this.body();
    return {
      key: def?.key ?? this.reportKey(),
      title: def?.label ?? 'التقارير',
      description: def?.description ?? '',
      filters: this.filterVms(),
      metrics: def?.metrics && body ? def.metrics(body) : undefined,
      hasMetrics: !!def?.metrics,
      tables: this.tables(),
      sections: def?.sections ? this.sections() : undefined,
      totalCount: def?.columns ? this.totalCount() : undefined,
    };
  });
}
