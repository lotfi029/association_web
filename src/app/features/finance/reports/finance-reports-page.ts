import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { type DateRangePreset, datePresetRange, formatDateOnly, monthStartCairo, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { XlsxExportInfo } from '@core/http/download';
import { reportCategory } from '@core/nav/ia';
import { injectRecordOpener } from '@core/nav/record-window';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { ReportQuery } from '@core/report/report-query';
import { FinanceReportParams, FinanceReportsApiService } from '@data/finance/finance-reports-api.service';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { enumOptions } from '@util/enum-labels';
import { AmsButton } from '@ui/button/button';
import { PRESET_LABELS } from '@ui/field/date-range';
import type { FieldOption } from '@ui/field/field';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsReportShell, ReportStatus } from '@ui/report-shell/report-shell';
import { readAllRows } from '@ui/report-shell/read-all-rows';
import type { ReportCellVm, ReportFilterVm, ReportViewModel } from '@ui/report-shell/report-view-model';
import { AmsSegmented } from '@ui/segmented/segmented';
import type { SortValue } from '@util/sort-rows';
import { NOT_IN_SCOPE, safeValue } from '../shared/finance-errors';
import {
  FinanceReportCell,
  FinanceReportDef,
  FinanceReportFilterDef,
  FinanceReportView,
  findFinanceReport,
  hasPockets,
  pageParams,
} from './finance-report-registry';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';

const CSV_PAGE_SIZE = 5000;

/** The wire fields the option lists read (accounts, categories, kitchens, seasons — `GET /accounts|/categories` or the
 * finance lookups, `Finance.Contracts/{Accounts,Categories,Lookups}`). */
interface NamedRow {
  readonly id: string;
  readonly nameAr: string;
  readonly number?: string;
  readonly code?: string;
}

interface ReportRequest {
  readonly def: FinanceReportDef;
  readonly params: FinanceReportParams;
}

/** A finance filter kind as the report shell edits it. */
function shellKind(kind: FinanceReportFilterDef['kind']): ReportFilterVm['kind'] {
  switch (kind) {
    case 'date':
      return kind;
    default:
      return 'select';
  }
}

/**
 * W11 (prototype v3.5 `vFRep`) — the finance reports: one generic screen over `FINANCE_REPORTS`. Each report runs
 * `GET /api/finance/reports/<path>` (`Finance.Reports.View`, the route's gate); a required filter left empty asks for it
 * instead of calling. «تصدير CSV» only with `Finance.Reports.Export` (hidden otherwise, and the call itself is gated —
 * never a 403): `?format=csv`, a UTF-8-with-BOM file saved under the server's name. Option lists are loaded only for the
 * filters the open report shows, each behind its own read permission.
 *
 * UIA-R: an adapter from the registry to `ams-report-shell`. The filters are `f.<param>` in the URL, applied as
 * they change; an old link with the bare names (`fundId`, `from`, …) is mapped once [V8]. The report's view (metrics,
 * titled tables with footers, notes) maps 1:1 onto the shell's view model.
 */
@Component({
  selector: 'app-finance-reports-page',
  imports: [AmsButton, AmsPageFrame, AmsReportShell, AmsSegmented],
  template: `
    <ams-page-frame>
    <ams-report-shell
      [vm]="vm()"
      [query]="query"
      [status]="status()"
      [error]="resultError()"
      [blocked]="blocked()"
      [basis]="report().allStates ? null : 'من الحركات المُرحّلة فقط'"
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
      @if (periods().length > 0) {
        <ams-segmented reportPeriod label="الفترة" [options]="periods()" [value]="period()" (valueChange)="pickPeriod($event)" data-testid="report-preset" />
      }
      @if (hasPockets()) {
        <ams-button reportPeriod class="pockets-toggle" variant="secondary" [attr.aria-pressed]="pockets()" data-testid="report-pockets" (click)="pockets.set(!pockets())">{{ pockets() ? 'إخفاء الجيوب' : 'عرض الجيوب' }}</ams-button>
      }
    </ams-report-shell>
    </ams-page-frame>
  `,
  styles: '.pockets-toggle { align-self: flex-start; }',
})
export class FinanceReportsPage {
  private readonly api = inject(FinanceReportsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly route = inject(ActivatedRoute);
  private readonly permissions = inject(PermissionService);
  protected readonly fundScope = inject(FundScopeStore);
  protected readonly category = reportCategory('finance');

  private readonly routeQuery = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  protected readonly report = computed(() => findFinanceReport(this.routeQuery().get('r')));
  protected readonly canExport = computed(() => this.permissions.has(FinancePermissions.Reports.Export) && !this.report().noCsv);
  /** R2W8: a report gated beyond Reports.View (the loan fund's Loans.View) is not run without it — never a 403. */
  protected readonly blocked = computed(() => {
    const { permission, fundKind } = this.report();
    if (permission && !this.permissions.has(permission)) return 'هذا التقرير لمن يملك صلاحية عرض القرض الحسن.';
    return fundKind && this.fundScope.lacks(fundKind) ? 'صندوق القرض الحسن خارج صناديقك.' : null;
  });

  protected readonly query: ReportQuery = new ReportQuery({
    report: () => this.report().key,
    params: () => this.report().filters.map((f) => f.param),
    defaultFor: (param) => {
      const f = this.report().filters.find((x) => x.param === param);
      return f ? this.defaultFor(f) : '';
    },
    varies: (param) => !!this.report().filters.find((f) => f.param === param)?.defaultValue,
    legacy: true,
    firstPage: 1,
    total: () => this.totalCount(),
    maxPageSize: () => this.report().maxPageSize,
    sortKeys: () => this.report().sortKeys,
  });

  constructor() {
    this.fundScope.ensureLoaded();
  }

  // ─── the ready periods of a report that names some («ملخص الحسابات») ───────────────────────────────────────────────
  protected readonly periods = computed(() => (this.report().periods ?? []).map((value) => ({ value, label: PRESET_LABELS[value] })));
  /** The ready period on screen; '' for dates of the person's own. */
  protected readonly period = computed(() => {
    const { from, to } = this.query.values();
    return this.periods().find(({ value }) => {
      const range = datePresetRange(value, todayCairo());
      return range.from === from && range.to === to;
    })?.value ?? '';
  });
  protected pickPeriod(value: string): void {
    const range = datePresetRange(value as DateRangePreset, todayCairo());
    // One write to the address, so the report is asked for once.
    this.query.type('from', range.from);
    this.query.set('to', range.to);
  }

  private hasKind(kind: FinanceReportFilterDef['kind']): boolean {
    return this.report().filters.some((f) => f.kind === kind);
  }

  private defaultFor(f: FinanceReportFilterDef): string | null {
    switch (f.defaultValue) {
      case 'monthStart':
        return monthStartCairo();
      case 'today':
        return todayCairo();
      case 'headerFund':
        if (!this.fundScope.ready()) return null;
        return this.fundScope.fundIdParam() ?? (f.required ? (this.fundScope.funds()[0]?.id ?? '') : '');
      default:
        return '';
    }
  }

  /** The required filters with no applied value — the report is not run (the shell names them). */
  private readonly missing = computed(() => {
    const applied = this.query.applied();
    return this.report().requires.filter((p) => !applied[p]);
  });

  protected readonly request = computed<ReportRequest | undefined>(() => {
    const def = this.report();
    if (this.blocked() || (def.fundKind && !this.fundScope.ready())) return undefined;
    if (def.filters.some((f) => f.defaultValue === 'headerFund') && !this.fundScope.ready()) return undefined;
    if (this.missing().length > 0) return undefined;
    if (def.paged && !this.query.sizeReady()) return undefined;
    const applied = this.query.applied();
    const params: Record<string, string | number> = {};
    for (const f of def.filters) {
      const value = applied[f.param];
      if (value) params[f.param] = value;
    }
    // The files and the paper start from these params too, so they follow the sort.
    if (def.paged) Object.assign(params, pageParams(def, this.query.page(), this.query.pageSize()), this.query.wireSort());
    return { def, params };
  });

  /** The reply with its `X-Total-Count` (BS-W5b: the sponsorship reports' total comes from the header). */
  protected readonly result = safeRxResource<{ readonly data: unknown; readonly total: number | null }, ReportRequest | undefined>({
    params: () => this.request(),
    stream: ({ params }) => this.api.getWithTotal<unknown>(params.def.path, params.params),
  });
  protected readonly resultError = computed(() => {
    const error = this.result.error();
    return error ? this.messageOf(error) : null;
  });
  private messageOf(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 404) return this.report().key === 'kitchen' ? 'الصندوق خارج نطاقك.' : NOT_IN_SCOPE;
      return this.errorDisplay.messageFor(error);
    }
    return 'حدث خطأ أثناء تحميل التقرير.';
  }
  private readonly view = computed<FinanceReportView | null>(() => {
    const reply = safeValue(this.result);
    const req = this.request();
    return reply !== undefined && req ? this.viewOf(req.def, reply.data) : null;
  });
  private viewOf(def: FinanceReportDef, data: unknown): FinanceReportView {
    return def.view(data, { headerFundId: this.fundScope.fundIdParam(), pockets: this.pockets() });
  }
  /** «عرض الجيوب»: hidden until asked for. */
  protected readonly pockets = signal(false);
  protected readonly hasPockets = computed(() => hasPockets(safeValue(this.result)?.data));
  protected readonly totalCount = computed(() => {
    const reply = safeValue(this.result);
    const def = this.report();
    return reply !== undefined && def.totalCount ? def.totalCount(reply.data, reply.total) : 0;
  });

  protected readonly status = computed<ReportStatus>(() => {
    if (!this.request()) return 'idle';
    if (this.result.error()) return 'error';
    if (this.view()) return 'ready';
    return 'loading';
  });

  // ─── option lists (each only for a report that shows it, each behind its read permission — never a 403) ───────────
  private readonly lookupsAllowed = computed(() =>
    this.permissions.has(FinancePermissions.Transactions.View),
  );

  private readonly accounts = safeHttpResource<readonly NamedRow[]>(() => {
    if (!this.hasKind('account')) return undefined;
    if (this.permissions.has(FinancePermissions.Accounts.View)) return { url: '/api/finance/accounts' };
    return this.lookupsAllowed() ? { url: '/api/finance/lookups/accounts' } : undefined;
  });
  private readonly categories = safeHttpResource<readonly NamedRow[]>(() => {
    if (!this.hasKind('category')) return undefined;
    if (this.permissions.has(FinancePermissions.Categories.View)) return { url: '/api/finance/categories', params: { includeInactive: true } };
    return this.lookupsAllowed() ? { url: '/api/finance/lookups/categories' } : undefined;
  });

  private withAll(label: string, rows: readonly FieldOption[]): readonly FieldOption[] {
    return [{ value: '', label }, ...rows];
  }

  private optionsFor(f: FinanceReportFilterDef): readonly FieldOption[] {
    const optional = !f.required;
    // UIA-R: a required select opens on «اختر …», never on its first option (which would read as already chosen).
    const list = (rows: readonly FieldOption[], all: string) => this.withAll(optional ? all : `اختر ${f.label}`, rows);
    switch (f.kind) {
      case 'fund':
        return list(
          this.fundScope.funds().map((x) => ({ value: x.id, label: x.nameAr })),
          'كل الصناديق في نطاقك',
        );
      case 'account':
        return list(
          (safeValue(this.accounts) ?? []).map((a) => ({ value: a.id, label: a.number ? `${a.nameAr} (${a.number})` : a.nameAr })),
          'كل الحسابات',
        );
      case 'category':
        return list(
          (safeValue(this.categories) ?? []).map((c) => ({ value: c.id, label: c.nameAr })),
          'كل البنود',
        );
      case 'transactionType':
        return list(enumOptions('transactionType'), 'كل الأنواع');
      case 'transactionStatus':
        return list(enumOptions('transactionStatus'), 'كل الحالات');
      case 'transactionSource':
        return list(enumOptions('transactionSource'), 'كل المصادر');
      default:
        return [];
    }
  }


  private readonly filterVms = computed<readonly ReportFilterVm[]>(() =>
    this.report().filters.map((f): ReportFilterVm => {
      const kind = shellKind(f.kind);
      const base = { param: f.param, label: f.label, required: !!f.required, kind };
      switch (kind) {
        case 'date':
          return { ...base, display: (v) => (v ? formatDateOnly(v) : '—') };
        default: {
          const options = this.optionsFor(f);
          return { ...base, options, display: (v) => options.find((o) => o.value === v)?.label ?? '—' };
        }
      }
    }),
  );

  private readonly openerOf = injectRecordOpener();
  private readonly cell = (row: unknown, key: string): ReportCellVm => {
    const cell = (row as Readonly<Record<string, FinanceReportCell>>)[key] ?? '';
    if (typeof cell === 'string') return { text: cell };
    return { text: cell.text, code: cell.code, tone: cell.tone, open: this.openerOf(cell.record, () => void this.result.reload()) };
  };
  private readonly sortValue = (row: unknown, key: string): SortValue => {
    const cell = (row as Readonly<Record<string, FinanceReportCell>>)[key];
    return typeof cell === 'object' ? (cell.sort ?? cell.text) : cell;
  };

  protected readonly vm = computed<ReportViewModel>(() => {
    const def = this.report();
    const v = this.view();
    return {
      key: def.key,
      title: def.label,
      description: def.description,
      filters: this.filterVms(),
      metrics: v?.metrics ?? [],
      hasMetrics: def.hasMetrics,
      tables: (v?.tables ?? []).map((t) => ({
        title: t.title,
        columns: t.columns,
        rows: t.rows,
        cell: this.cell,
        sortValue: t.fixedOrder ? undefined : this.sortValue,
        footer: t.footer,
        empty: t.empty ?? 'لا بيانات.',
      })),
      notes: v?.notes ?? [],
      totalCount: def.paged ? this.totalCount() : undefined,
      printable: def.printable,
    };
  });

  /** Every row for the paper. A paged finance report is one table, so its pages join into that table. */
  protected readonly readAll = readAllRows(
    () => {
      const req = this.request();
      if (!req) return null;
      const { def, params } = req;
      return {
        table: this.vm().tables[0],
        firstPage: 1,
        fetchPage: async (page, size) => {
          const reply = await firstValueFrom(this.api.getWithTotal<unknown>(def.path, { ...params, ...pageParams(def, page, size) }));
          return { items: this.viewOf(def, reply.data).tables[0].rows, totalCount: def.totalCount?.(reply.data, reply.total) ?? 0 };
        },
      };
    },
    (error) => this.messageOf(error),
  );

  // ─── CSV (the applied filters) ─────────────────────────────────────────────────────────────────────────────────────
  protected readonly exporting = signal(false);
  protected readonly exportError = signal<string | null>(null);

  protected exportCsv(): Promise<void> {
    return this.export(null);
  }

  /** «تصدير Excel» (design B): the same request as the CSV with `format=xlsx`, the title and the applied filters. */
  protected exportXlsx(info: XlsxExportInfo): Promise<void> {
    return this.export(info);
  }

  private async export(xlsx: XlsxExportInfo | null): Promise<void> {
    const req = this.request();
    if (!req || !this.canExport()) return; // gate the call, not only the button
    const params: Record<string, string | number> = { ...req.params };
    if (req.def.paged && req.def.pageParam?.base === 0) {
      // BS-A9: the CSV is the whole filter (the endpoint ignores the page when exporting).
      delete params['page'];
      delete params[req.def.pageParam.size];
    } else if (req.def.paged) {
      params['page'] = 1;
      params['size'] = CSV_PAGE_SIZE;
    }
    this.exporting.set(true);
    this.exportError.set(null);
    try {
      if (xlsx) await this.api.downloadXlsx(req.def.path, params, xlsx);
      else await this.api.downloadCsv(req.def.path, params);
    } catch (error: unknown) {
      this.exportError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ أثناء التصدير.');
    } finally {
      this.exporting.set(false);
    }
  }
}
