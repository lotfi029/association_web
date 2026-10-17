import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { monthStartCairo, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { FinanceReportParams, FinanceReportsApiService } from '@data/finance/finance-reports-api.service';
import type { FinanceBeneficiaryLookupItem } from '@data/finance/models/finance-lookup.model';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { enumOptions } from '@util/enum-labels';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsEntityPicker, EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsDateRange } from '@ui/field/date-range';
import { dateRangeRoles } from '@util/date-filters';
import { AmsMetric } from '@ui/metric/metric';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { NOT_IN_SCOPE, safeValue } from '../shared/finance-errors';
import {
  FINANCE_REPORTS,
  FinanceReportDef,
  FinanceReportFilterDef,
  FinanceReportView,
  GROUP_BY_OPTIONS,
  findFinanceReport,
  pageParams,
} from './finance-report-registry';

const PAGE_SIZE = 50;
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

/**
 * W11 (prototype v3.5 `vFRep`) — «التقارير المالية»: one generic page over `FINANCE_REPORTS` (the registry pattern of the
 * Kitchen/Inventory reports). The report and its filters live in the query string (`?r=fund&fundId=…&from=…`), so no
 * child route is needed. Each report runs `GET /api/finance/reports/<path>` (`Finance.Reports.View`, the route's gate);
 * a required filter left empty asks for it instead of calling. «تصدير CSV» only with `Finance.Reports.Export` (hidden
 * otherwise, and the call itself is gated — never a 403): `?format=csv`, a UTF-8-with-BOM file saved under the server's
 * name. Option lists are loaded only for the filters the open report shows, each behind its own read permission.
 */
@Component({
  selector: 'app-finance-reports-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsEntityPicker, AmsDateRange, AmsField, AmsMetric, AmsSupplierLookupPicker],
  templateUrl: './finance-reports-page.html',
  styleUrls: ['../shared/finance.scss', './finance-reports-page.scss'],
})
export class FinanceReportsPage {
  private readonly api = inject(FinanceReportsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);
  protected readonly fundScope = inject(FundScopeStore);
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly reports = FINANCE_REPORTS;

  private readonly query = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  protected readonly report = computed(() => findFinanceReport(this.query().get('r')));
  /** من/إلى pairs render as one `ams-date-range`; the params and query string stay two. */
  protected readonly rangeRoles = computed(() => dateRangeRoles(this.report().filters));
  protected readonly page = computed(() => Math.max(1, Number.parseInt(this.query().get('page') ?? '1', 10) || 1));
  protected readonly canExport = computed(() => this.permissions.has(FinancePermissions.Reports.Export) && !this.report().noCsv);
  /** R2W8: a report gated beyond Reports.View (the loan fund's Loans.View) is not run without it — never a 403. */
  protected readonly allowed = computed(() => {
    const p = this.report().permission;
    return !p || this.permissions.has(p);
  });

  constructor() {
    this.fundScope.ensureLoaded();
    // The sponsor filter's label, resolved through the supplier lookup (ids mode) for a caller without Suppliers.View.
    effect(() => {
      const id = this.query().get('sponsorId');
      if (id && this.hasKind('sponsor')) this.referenceStore.resolveSuppliers([id]);
    });
  }

  private hasKind(kind: FinanceReportFilterDef['kind']): boolean {
    return this.report().filters.some((f) => f.kind === kind);
  }

  // ─── filter values (query string, else the filter's default) ──────────────────────────────────────────────────────
  protected rawValue(f: FinanceReportFilterDef): string {
    return this.query().get(f.param) ?? '';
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

  /** What the filter shows and sends: the query value, or its default. */
  protected valueOf(f: FinanceReportFilterDef): string {
    return this.query().has(f.param) ? this.rawValue(f) : this.defaultFor(f);
  }

  protected readonly missing = computed(() => this.report().filters.filter((f) => f.required && !this.valueOf(f)).map((f) => f.label));

  protected readonly request = computed<ReportRequest | undefined>(() => {
    const def = this.report();
    if (!this.allowed()) return undefined;
    if (def.filters.some((f) => f.defaultValue === 'headerFund') && !this.fundScope.ready()) return undefined;
    if (this.missing().length > 0) return undefined;
    const params: Record<string, string | number> = {};
    for (const f of def.filters) {
      const value = this.valueOf(f);
      if (value) params[f.param] = value;
    }
    if (def.paged) Object.assign(params, pageParams(def, this.page(), PAGE_SIZE));
    return { def, params };
  });

  /** The reply with its `X-Total-Count` (BS-W5b: the sponsorship reports' total comes from the header). */
  protected readonly result = rxResource<{ readonly data: unknown; readonly total: number | null }, ReportRequest | undefined>({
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
  protected readonly view = computed<FinanceReportView | null>(() => {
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
  protected readonly monthMax = computed(() => {
    const [y, m] = todayCairo().split('-').map(Number);
    const next = new Date(Date.UTC(y, m - 1 + 12, 1));
    return next.toISOString().slice(0, 7);
  });
  protected readonly dueOnlyOptions: readonly FieldOption[] = [
    { value: 'true', label: 'من عليه مستحقات فقط' },
    { value: 'false', label: 'كل الكفلاء' },
  ];
  protected readonly pageCount = computed(() => Math.max(1, Math.ceil(this.totalCount() / PAGE_SIZE)));
  protected readonly pageSize = PAGE_SIZE;

  // ─── navigation ───────────────────────────────────────────────────────────────────────────────────────────────────
  protected selectReport(key: string): void {
    this.exportError.set(null);
    // D1: keep the Reports hub's module (`m`) while switching report.
    void this.router.navigate([], { relativeTo: this.route, queryParams: { m: this.query().get('m'), r: key }, replaceUrl: true });
  }

  protected setFilter(param: string, value: string | null): void {
    const extra: Record<string, string | null> = { page: null };
    if (param === 'kitchenId') extra['seasonId'] = null;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { r: this.report().key, [param]: value ?? '', ...extra },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected goToPage(page: number): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { page }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  // ─── option lists (each only for a report that shows it, each behind its read permission — never a 403) ───────────
  private readonly lookupsAllowed = computed(() =>
    this.permissions.hasAny([FinancePermissions.Transactions.View, FinancePermissions.Sponsorships.View]),
  );

  private readonly accounts = httpResource<readonly NamedRow[]>(() => {
    if (!this.hasKind('account')) return undefined;
    if (this.permissions.has(FinancePermissions.Accounts.View)) return { url: '/api/finance/accounts' };
    return this.lookupsAllowed() ? { url: '/api/finance/lookups/accounts' } : undefined;
  });
  private readonly categories = httpResource<readonly NamedRow[]>(() => {
    if (!this.hasKind('category')) return undefined;
    if (this.permissions.has(FinancePermissions.Categories.View)) return { url: '/api/finance/categories', params: { includeInactive: true } };
    return this.lookupsAllowed() ? { url: '/api/finance/lookups/categories' } : undefined;
  });
  private readonly kitchens = httpResource<readonly NamedRow[]>(() =>
    this.hasKind('kitchen') && this.lookupsAllowed() ? { url: '/api/finance/lookups/kitchens', params: { take: 50 } } : undefined,
  );
  private readonly seasons = httpResource<readonly NamedRow[]>(() => {
    if (!this.hasKind('season') || !this.lookupsAllowed()) return undefined;
    const kitchenId = this.query().get('kitchenId');
    const params: Record<string, string | number> = { take: 50 };
    if (kitchenId) params['kitchenId'] = kitchenId;
    return { url: '/api/finance/lookups/seasons', params };
  });

  private withAll(label: string, rows: readonly FieldOption[]): readonly FieldOption[] {
    return [{ value: '', label }, ...rows];
  }

  protected optionsFor(f: FinanceReportFilterDef): readonly FieldOption[] {
    const optional = !f.required;
    const list = (rows: readonly FieldOption[], all: string) => (optional ? this.withAll(all, rows) : rows);
    switch (f.kind) {
      case 'fund':
        return list(
          this.fundScope.funds().map((x) => ({ value: x.id, label: x.nameAr })),
          'كل الصناديق في نطاقك',
        );
      case 'account': {
        const fundId = this.query().get('fundId') ?? this.fundScope.fundIdParam();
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
      default:
        return [];
    }
  }

  // ─── sponsor (supplier lookup) and beneficiary (finance lookup) pickers ────────────────────────────────────────────
  protected readonly canLookupSuppliers = this.referenceStore.canLookupSuppliers;
  protected readonly searchSuppliers = this.referenceStore.searchSuppliers;
  protected sponsorLabel(): string | null {
    const id = this.query().get('sponsorId');
    return id ? (this.referenceStore.suppliers().get(id)?.nameAr ?? null) : null;
  }

  private readonly beneficiarySearch = signal('');
  private readonly beneficiaryResults = httpResource<readonly FinanceBeneficiaryLookupItem[]>(() => {
    const search = this.beneficiarySearch().trim();
    return this.hasKind('beneficiary') && this.lookupsAllowed() && search
      ? { url: '/api/finance/lookups/beneficiaries', params: { search, take: 20 } }
      : undefined;
  });
  private readonly beneficiarySelected = httpResource<readonly FinanceBeneficiaryLookupItem[]>(() => {
    const id = this.query().get('beneficiaryId');
    return id && this.hasKind('beneficiary') && this.lookupsAllowed() ? { url: '/api/finance/lookups/beneficiaries', params: { ids: id } } : undefined;
  });
  protected readonly canLookupBeneficiaries = this.lookupsAllowed;
  protected readonly beneficiaryOptions = computed<readonly EntityPickerOption[]>(() =>
    (safeValue(this.beneficiaryResults) ?? []).map((b) => ({ id: b.id, label: `${b.fullNameAr} (${b.number})` })),
  );
  protected readonly beneficiaryLoading = computed(() => this.beneficiaryResults.isLoading());
  protected beneficiaryLabel(): string | null {
    const id = this.query().get('beneficiaryId');
    return id ? (safeValue(this.beneficiarySelected)?.find((b) => b.id === id)?.fullNameAr ?? null) : null;
  }
  protected onBeneficiarySearch(text: string): void {
    this.beneficiarySearch.set(text);
  }

  // ─── CSV ──────────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly exporting = signal(false);
  protected readonly exportError = signal<string | null>(null);

  protected async exportCsv(): Promise<void> {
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
      await this.api.downloadCsv(req.def.path, params);
    } catch (error: unknown) {
      this.exportError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ أثناء التصدير.');
    } finally {
      this.exporting.set(false);
    }
  }
}
