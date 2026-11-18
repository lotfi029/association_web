import { HttpErrorResponse } from '@angular/common/http';
import { Component, TemplateRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { formatDateOnly, formatMonth, monthStartCairo, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { XlsxExportInfo } from '@core/http/download';
import { reportCategory } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { ReportQuery } from '@core/report/report-query';
import { FinanceReportParams, FinanceReportsApiService } from '@data/finance/finance-reports-api.service';
import type { FinanceBeneficiaryLookupItem } from '@data/finance/models/finance-lookup.model';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { enumOptions } from '@util/enum-labels';
import { AmsEntityPicker, EntityPickerOption } from '@ui/entity-picker/entity-picker';
import type { FieldOption } from '@ui/field/field';
import { AmsReportShell, ReportStatus } from '@ui/report-shell/report-shell';
import type { ReportFilterEditorCtx, ReportFilterVm, ReportViewModel } from '@ui/report-shell/report-view-model';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { NOT_IN_SCOPE, safeValue } from '../shared/finance-errors';
import {
  FinanceReportDef,
  FinanceReportFilterDef,
  FinanceReportView,
  GROUP_BY_OPTIONS,
  findFinanceReport,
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
  readonly fundId?: string;
}

interface ReportRequest {
  readonly def: FinanceReportDef;
  readonly params: FinanceReportParams;
}

/** A finance filter kind as the report shell edits it. */
function shellKind(kind: FinanceReportFilterDef['kind']): ReportFilterVm['kind'] {
  switch (kind) {
    case 'date':
    case 'month':
      return kind;
    case 'sponsor':
    case 'beneficiary':
      return 'custom';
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
 * UIA-R: an adapter from the registry to `ams-report-shell`. The filters are `f.<param>` in the URL (applied with
 * «تطبيق»); an old link with the bare names (`fundId`, `from`, …) is mapped once [V8]. The report's view (metrics,
 * titled tables with footers, notes) maps 1:1 onto the shell's view model; the sponsor and beneficiary pickers are the
 * `custom` editors below, owned by this screen.
 */
@Component({
  selector: 'app-finance-reports-page',
  imports: [AmsEntityPicker, AmsReportShell, AmsSupplierLookupPicker],
  template: `
    <ams-report-shell
      [vm]="vm()"
      [query]="query"
      [status]="status()"
      [error]="resultError()"
      [blocked]="allowed() ? null : 'هذا التقرير لمن يملك صلاحية عرض القرض الحسن.'"
      [moduleId]="category.id"
      [moduleLabel]="category.label"
      [icon]="category.icon"
      [canExport]="canExport()"
      [exporting]="exporting()"
      [exportError]="exportError()"
      (exportCsv)="exportCsv()"
      (exportXlsx)="exportXlsx($event)"
    />

    <ng-template #sponsorEditor let-value let-label="label" let-set="set">
      <ams-supplier-lookup-picker
        [label]="label"
        [search]="searchSuppliers"
        [selectedLabel]="sponsorName(value)"
        [value]="value || null"
        (valueChange)="set($event)"
      />
    </ng-template>
    <ng-template #beneficiaryEditor let-value let-label="label" let-set="set">
      <ams-entity-picker
        [label]="label"
        placeholder="ابحث عن مستفيد…"
        [options]="beneficiaryOptions()"
        [loading]="beneficiaryLoading()"
        [selectedLabel]="beneficiaryName(value)"
        [value]="value || null"
        (valueChange)="pickBeneficiary($event, set)"
        (searchChanged)="onBeneficiarySearch($event)"
        (cleared)="set(null)"
      />
    </ng-template>
  `,
})
export class FinanceReportsPage {
  private readonly api = inject(FinanceReportsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly route = inject(ActivatedRoute);
  private readonly permissions = inject(PermissionService);
  protected readonly fundScope = inject(FundScopeStore);
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly category = reportCategory('finance');

  private readonly routeQuery = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  protected readonly report = computed(() => findFinanceReport(this.routeQuery().get('r')));
  protected readonly canExport = computed(() => this.permissions.has(FinancePermissions.Reports.Export) && !this.report().noCsv);
  /** R2W8: a report gated beyond Reports.View (the loan fund's Loans.View) is not run without it — never a 403. */
  protected readonly allowed = computed(() => {
    const p = this.report().permission;
    return !p || this.permissions.has(p);
  });

  protected readonly query: ReportQuery = new ReportQuery({
    params: () => this.report().filters.map((f) => f.param),
    defaultFor: (param) => {
      const f = this.report().filters.find((x) => x.param === param);
      return f ? this.defaultFor(f) : '';
    },
    linked: { kitchenId: ['seasonId'] },
    legacy: true,
    firstPage: 1,
    total: () => this.totalCount(),
  });

  constructor() {
    this.fundScope.ensureLoaded();
    // The sponsor chip's name, resolved through the supplier lookup (ids mode) for a caller without Suppliers.View.
    effect(() => {
      const id = this.query.values()['sponsorId'];
      if (id && this.hasKind('sponsor')) this.referenceStore.resolveSuppliers([id]);
    });
  }

  private hasKind(kind: FinanceReportFilterDef['kind']): boolean {
    return this.report().filters.some((f) => f.kind === kind);
  }

  private defaultFor(f: FinanceReportFilterDef): string {
    switch (f.defaultValue) {
      case 'monthStart':
        return monthStartCairo();
      case 'today':
        return todayCairo();
      case 'sponsorship':
        return 'sponsorship';
      // BS-W5b: R-S1 / R-S3 open on 1 January (the dashboard's default range); R-S2 on the current month.
      case 'yearStart':
        return `${todayCairo().slice(0, 4)}-01-01`;
      case 'currentMonth':
        return todayCairo().slice(0, 7);
      case 'true':
        return 'true';
      case 'headerFund':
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
    if (!this.allowed()) return undefined;
    if (def.filters.some((f) => f.defaultValue === 'headerFund') && !this.fundScope.ready()) return undefined;
    if (this.missing().length > 0) return undefined;
    const applied = this.query.applied();
    const params: Record<string, string | number> = {};
    for (const f of def.filters) {
      const value = applied[f.param];
      if (value) params[f.param] = value;
    }
    if (def.paged) Object.assign(params, pageParams(def, this.query.page(), this.query.pageSize()));
    return { def, params };
  });

  /** The reply with its `X-Total-Count` (BS-W5b: the sponsorship reports' total comes from the header). */
  protected readonly result = safeRxResource<{ readonly data: unknown; readonly total: number | null }, ReportRequest | undefined>({
    params: () => this.request(),
    stream: ({ params }) => this.api.getWithTotal<unknown>(params.def.path, params.params),
  });
  protected readonly resultError = computed(() => {
    const error = this.result.error();
    if (!error) return null;
    if (error instanceof HttpErrorResponse) {
      if (error.status === 404) return this.report().key === 'kitchen' ? 'صندوق المطبخ خارج نطاقك.' : NOT_IN_SCOPE;
      return this.errorDisplay.messageFor(error);
    }
    return 'حدث خطأ أثناء تحميل التقرير.';
  });
  private readonly view = computed<FinanceReportView | null>(() => {
    const reply = safeValue(this.result);
    const req = this.request();
    return reply !== undefined && req ? req.def.view(reply.data, { headerFundId: this.fundScope.fundIdParam() }) : null;
  });
  protected readonly totalCount = computed(() => {
    const reply = safeValue(this.result);
    const def = this.report();
    return reply !== undefined && def.totalCount ? def.totalCount(reply.data, reply.total) : 0;
  });
  /** BS-W5b: R-S2's month picker — up to the current month + 12 (N3; the lower bound is the API's, its 400 shown). */
  private readonly monthMax = computed(() => {
    const [y, m] = todayCairo().split('-').map(Number);
    const next = new Date(Date.UTC(y, m - 1 + 12, 1));
    return next.toISOString().slice(0, 7);
  });
  private readonly dueOnlyOptions: readonly FieldOption[] = [
    { value: 'true', label: 'من عليه مستحقات فقط' },
    { value: 'false', label: 'كل الكفلاء' },
  ];

  protected readonly status = computed<ReportStatus>(() => {
    if (!this.request()) return 'idle';
    if (this.result.error()) return 'error';
    if (this.view()) return 'ready';
    return 'loading';
  });

  // ─── option lists (each only for a report that shows it, each behind its read permission — never a 403) ───────────
  private readonly lookupsAllowed = computed(() =>
    this.permissions.hasAny([FinancePermissions.Transactions.View, FinancePermissions.Sponsorships.View]),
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
  private readonly kitchens = safeHttpResource<readonly NamedRow[]>(() =>
    this.hasKind('kitchen') && this.lookupsAllowed() ? { url: '/api/finance/lookups/kitchens', params: { take: 50 } } : undefined,
  );
  private readonly seasons = safeHttpResource<readonly NamedRow[]>(() => {
    if (!this.hasKind('season') || !this.lookupsAllowed()) return undefined;
    const kitchenId = this.query.values()['kitchenId'];
    const params: Record<string, string | number> = { take: 50 };
    if (kitchenId) params['kitchenId'] = kitchenId;
    return { url: '/api/finance/lookups/seasons', params };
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
      case 'account': {
        const fundId = this.query.values()['fundId'] || this.fundScope.fundIdParam();
        const rows = (safeValue(this.accounts) ?? []).filter((a) => !fundId || !a.fundId || a.fundId === fundId);
        return list(
          rows.map((a) => ({ value: a.id, label: a.number ? `${a.nameAr} (${a.number})` : a.nameAr })),
          'كل الحسابات',
        );
      }
      case 'category':
        return list(
          (safeValue(this.categories) ?? []).map((c) => ({ value: c.id, label: c.nameAr })),
          'كل البنود',
        );
      case 'kitchen':
        return list(
          (safeValue(this.kitchens) ?? []).map((k) => ({ value: k.id, label: k.nameAr })),
          'كل المطابخ',
        );
      case 'season':
        return list(
          (safeValue(this.seasons) ?? []).map((s) => ({ value: s.id, label: s.code ? `${s.nameAr} (${s.code})` : s.nameAr })),
          'كل المواسم',
        );
      case 'transactionType':
        return list(enumOptions('transactionType'), 'كل الأنواع');
      case 'transactionStatus':
        return list(enumOptions('transactionStatus'), 'كل الحالات');
      case 'sponsorshipStatus':
        return list(enumOptions('sponsorshipStatus'), 'كل الحالات');
      case 'groupBy':
        return GROUP_BY_OPTIONS;
      case 'dueOnly':
        return this.dueOnlyOptions;
      default:
        return [];
    }
  }

  private readonly sponsorEditor = viewChild<TemplateRef<ReportFilterEditorCtx>>('sponsorEditor');
  private readonly beneficiaryEditor = viewChild<TemplateRef<ReportFilterEditorCtx>>('beneficiaryEditor');

  private readonly filterVms = computed<readonly ReportFilterVm[]>(() =>
    this.report().filters.map((f): ReportFilterVm => {
      const kind = shellKind(f.kind);
      const base = { param: f.param, label: f.label, required: !!f.required, kind };
      switch (kind) {
        case 'date':
          return { ...base, display: (v) => (v ? formatDateOnly(v) : '—') };
        case 'month':
          return { ...base, maxDate: this.monthMax(), display: (v) => (v ? formatMonth(v) : '—') };
        case 'custom':
          return f.kind === 'sponsor'
            ? { ...base, editor: this.sponsorEditor(), visible: this.canLookupSuppliers(), display: (v) => (v ? (this.sponsorName(v) ?? '—') : 'كل الكفلاء') }
            : {
                ...base,
                editor: this.beneficiaryEditor(),
                visible: this.lookupsAllowed(),
                display: (v) => (v ? (this.beneficiaryName(v) ?? '—') : 'كل المستفيدين'),
              };
        default: {
          const options = this.optionsFor(f);
          return { ...base, options, display: (v) => options.find((o) => o.value === v)?.label ?? '—' };
        }
      }
    }),
  );

  protected readonly vm = computed<ReportViewModel>(() => {
    const def = this.report();
    const v = this.view();
    return {
      key: def.key,
      title: def.label,
      description: def.description,
      filters: this.filterVms(),
      metrics: v?.metrics ?? [],
      tables: (v?.tables ?? []).map((t) => ({ title: t.title, columns: t.columns, rows: t.rows, footer: t.footer, empty: t.empty ?? 'لا بيانات.' })),
      notes: v?.notes ?? [],
      totalCount: def.paged ? this.totalCount() : undefined,
      printable: def.printable,
    };
  });

  // ─── sponsor (supplier lookup) and beneficiary (finance lookup) pickers ────────────────────────────────────────────
  protected readonly canLookupSuppliers = this.referenceStore.canLookupSuppliers;
  protected readonly searchSuppliers = this.referenceStore.searchSuppliers;
  protected sponsorName(id: string): string | null {
    return id ? (this.referenceStore.suppliers().get(id)?.nameAr ?? null) : null;
  }

  private readonly beneficiarySearch = signal('');
  /** Names of beneficiaries picked in this session (a pick before «تطبيق» is not in the URL yet). */
  private readonly pickedBeneficiaries = signal<ReadonlyMap<string, string>>(new Map());
  private readonly beneficiaryResults = safeHttpResource<readonly FinanceBeneficiaryLookupItem[]>(() => {
    const search = this.beneficiarySearch().trim();
    return this.hasKind('beneficiary') && this.lookupsAllowed() && search
      ? { url: '/api/finance/lookups/beneficiaries', params: { search, take: 20 } }
      : undefined;
  });
  private readonly beneficiarySelected = safeHttpResource<readonly FinanceBeneficiaryLookupItem[]>(() => {
    const id = this.query.applied()['familyId'];
    return id && this.hasKind('beneficiary') && this.lookupsAllowed() ? { url: '/api/finance/lookups/beneficiaries', params: { ids: id } } : undefined;
  });
  protected readonly beneficiaryOptions = computed<readonly EntityPickerOption[]>(() =>
    (safeValue(this.beneficiaryResults) ?? []).map((b) => ({ id: b.id, label: `${b.fullNameAr} (${b.number})` })),
  );
  protected readonly beneficiaryLoading = computed(() => this.beneficiaryResults.isLoading());
  protected beneficiaryName(id: string): string | null {
    if (!id) return null;
    return this.pickedBeneficiaries().get(id) ?? safeValue(this.beneficiarySelected)?.find((b) => b.id === id)?.fullNameAr ?? null;
  }
  protected onBeneficiarySearch(text: string): void {
    this.beneficiarySearch.set(text);
  }
  protected pickBeneficiary(id: string | null, set: (value: string | null) => void): void {
    const picked = id ? safeValue(this.beneficiaryResults)?.find((b) => b.id === id) : undefined;
    if (picked) this.pickedBeneficiaries.update((m) => new Map(m).set(picked.id, picked.fullNameAr));
    set(id);
  }

  // ─── CSV (the applied filters, never pending edits) ────────────────────────────────────────────────────────────────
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
