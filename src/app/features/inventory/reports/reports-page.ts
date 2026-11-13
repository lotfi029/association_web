import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { reportCategory } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { ReportQuery } from '@core/report/report-query';
import { downloadCsv, toCsv } from '@core/csv/csv';
import { InventoryReportsApiService } from '@data/inventory/reports-api.service';
import type { BatchTraceReport, ReportPage } from '@data/inventory/models/report.model';
import { ReferenceStore } from '@data/reference/reference-store';
import type { FieldOption } from '@ui/field/field';
import { AmsReportShell, ReportStatus } from '@ui/report-shell/report-shell';
import type { ReportFilterKind, ReportFilterVm, ReportViewModel } from '@ui/report-shell/report-view-model';
import { ReportDef, ReportFilterDef, ReportCtx, findInventoryReport } from './report-registry';
import { enumOptions } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';

const TRANSACTION_TYPE_OPTIONS: readonly FieldOption[] = [
  { value: '', label: 'كل الأنواع' },
  // RVF: the words come from the one label table (util/enum-labels `stockTransactionType`).
  ...enumOptions('stockTransactionType'),
];
const SUPPLIER_TYPE_OPTIONS: readonly FieldOption[] = [
  { value: '', label: 'كل الأنواع' },
  { value: 'Vendor', label: 'مورد' },
  { value: 'DonorOrganisation', label: 'متبرع مؤسسي' },
  { value: 'DonorIndividual', label: 'متبرع فرد' },
  { value: 'Government', label: 'جهة حكومية' },
  { value: 'Other', label: 'أخرى' },
];
/** INV2-S8: the adjustments report reads the stock counts — `CountReason` (the old adjustment names are API aliases). */
const COUNT_REASON_OPTIONS: readonly FieldOption[] = [{ value: '', label: 'كل الأسباب' }, ...enumOptions('countReason')];
const TRANSFER_STATUS_OPTIONS: readonly FieldOption[] = [
  { value: '', label: 'كل الحالات' },
  { value: 'Draft', label: 'مسودة' },
  { value: 'Dispatched', label: 'مُرسل' },
  { value: 'Received', label: 'مستلم' },
  { value: 'Cancelled', label: 'ملغي' },
];

/** UIA-R: how a registry filter kind is edited in the report shell. */
function shellKind(kind: ReportFilterDef['kind']): ReportFilterKind {
  switch (kind) {
    case 'date':
    case 'number':
    case 'text':
    case 'checkbox':
      return kind;
    default:
      return 'select';
  }
}

/** M8 — the inventory reports (FR-RPT-001..013), one generic screen over `report-registry.ts`. UIA-R: an adapter from
 * the registry to `ams-report-shell` — the filters live in the URL (`f.<param>`, applied with «تطبيق»), the page is
 * 1-based on screen and 0-based on the wire (`ReportQuery.wirePage()`), and the CSV export (`Inventory.Reports.Export`)
 * pages through the server's export cap as before. */
@Component({
  selector: 'app-inventory-reports-page',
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
      [canExport]="permissions.has(InventoryPermissions.Reports.Export)"
      [exporting]="exporting()"
      [exportProgress]="exportProgress()"
      [exportError]="exportError()"
      (exportCsv)="exportCsv()"
    />
  `,
})
export class InventoryReportsPage {
  private readonly api = inject(InventoryReportsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly route = inject(ActivatedRoute);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly category = reportCategory('inventory');

  private readonly paramMap = toSignal(this.route.paramMap, { initialValue: this.route.snapshot.paramMap });
  private readonly queryMap = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  /** Hosted by the Reports hub (`/reports?m=inventory&r=<key>`); `:key` is the pre-v2 `/inventory/reports/:key` form. */
  protected readonly reportKey = computed(() => this.paramMap().get('key') ?? this.queryMap().get('r') ?? 'current-stock');
  protected readonly report = computed(() => findInventoryReport(this.reportKey()));

  protected readonly ctx = computed<ReportCtx>(() => ({ referenceStore: this.referenceStore }));

  private readonly warehouseOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل المخازن' },
    // INV2-S8: the warehouse map now names kitchen stores too; the reports' picker stays the main warehouses (active or not).
    ...[...this.referenceStore.warehouses().values()].filter((w) => !w.isKitchenStore).map((w) => ({ value: w.id, label: w.nameAr })),
  ]);
  private readonly supplierOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الموردين' },
    ...[...this.referenceStore.suppliers().values()].map((s) => ({ value: s.id, label: s.nameAr })),
  ]);
  private readonly categoryOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الفئات' },
    ...[...this.referenceStore.categories().values()].map((c) => ({ value: c.id, label: c.nameAr })),
  ]);
  private readonly productOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الأصناف' },
    ...[...this.referenceStore.products().values()].map((p) => ({ value: p.id, label: p.nameAr })),
  ]);
  private readonly beneficiaryOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'اختر مستفيدًا' },
    ...[...this.referenceStore.beneficiaries().values()].map((b) => ({ value: b.id, label: b.fullNameAr })),
  ]);

  private optionsFor(kind: string): readonly FieldOption[] {
    switch (kind) {
      case 'warehouse':
        return this.warehouseOptions();
      case 'supplier':
        return this.supplierOptions();
      case 'category':
        return this.categoryOptions();
      case 'product':
        return this.productOptions();
      case 'beneficiary':
        return this.beneficiaryOptions();
      case 'transactionType':
        return TRANSACTION_TYPE_OPTIONS;
      case 'supplierType':
        return SUPPLIER_TYPE_OPTIONS;
      case 'countReason':
        return COUNT_REASON_OPTIONS;
      case 'transferStatus':
        return TRANSFER_STATUS_OPTIONS;
      default:
        return [];
    }
  }

  protected readonly query: ReportQuery = new ReportQuery({
    params: () => this.report()?.filters.map((f) => f.param) ?? [],
    total: () => this.totalCount(),
    // CAT: a `defaultOn` checkbox is on until the user turns it off.
    defaultFor: (param) => (this.report()?.filters.find((f) => f.param === param)?.defaultOn ? 'true' : ''),
  });

  private readonly filterVms = computed<readonly ReportFilterVm[]>(() =>
    (this.report()?.filters ?? []).map((f) => {
      const kind = shellKind(f.kind);
      const options = kind === 'select' ? this.optionsFor(f.kind) : undefined;
      return {
        param: f.param,
        label: f.label,
        required: !!f.required,
        kind,
        options,
        display: (value: string) => {
          if (kind === 'select') return options?.find((o) => o.value === value)?.label ?? '—';
          if (kind === 'date') return value ? formatDateOnly(value) : '—';
          if (kind === 'checkbox') return value === 'true' ? 'نعم' : 'لا';
          return value || '—';
        },
      };
    }),
  );

  /** Every required filter has a value in the URL. */
  protected readonly canRun = computed(() => {
    const def = this.report();
    if (!def) return false;
    if (def.permission && !this.permissions.has(def.permission)) return false;
    const applied = this.query.applied();
    return def.requires.every((p) => !!applied[p]);
  });

  private buildRequestParams(def: ReportDef, paged: boolean): Record<string, unknown> {
    const applied = this.query.applied();
    const params: Record<string, unknown> = paged && !def.notPaged ? { ...this.query.wirePage() } : {};
    for (const f of def.filters) {
      const raw = applied[f.param];
      if (f.defaultOn) params[f.param] = raw === 'true';
      else if (raw) params[f.param] = f.kind === 'checkbox' ? raw === 'true' : f.kind === 'number' ? Number(raw) : raw;
    }
    return params;
  }

  protected readonly result = safeRxResource<ReportPage<unknown> | BatchTraceReport, { def: ReportDef; params: Record<string, unknown> } | undefined>({
    params: () => {
      const def = this.report();
      if (!def || !this.canRun()) return undefined;
      return { def, params: this.buildRequestParams(def, true) };
    },
    stream: ({ params }) => params.def.fetch(this.api, params.params),
  });

  /** M9 F10/R11: `.value()` throws while the resource is in its error state — every read is guarded by `hasValue()`. */
  protected readonly resultError = computed(() => {
    const error = this.result.error();
    if (!error) return null;
    return error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ أثناء تحميل التقرير.';
  });
  protected readonly items = computed<readonly unknown[]>(() => {
    if (!this.result.hasValue()) return [];
    const v = this.result.value();
    return 'items' in v ? v.items : (v as BatchTraceReport).transactions;
  });

  /** Several report rows (`stock-movement`, `batch-traceability`) carry a raw `employeeId` their column renders through
   * `ReferenceStore.employeeNames()` — resolved here for the rows on screen, never shown as a GUID. */
  constructor() {
    effect(() => {
      // RVF (R1): every id kind the rows carry is resolved through the lookups (a role without the whole list, or the list
      // still loading, read the GUID before).
      const rows = this.items() as readonly Record<string, unknown>[];
      const ids = (key: string): string[] => [...new Set(rows.map((r) => r[key]).filter((v): v is string => typeof v === 'string' && !!v))];
      const employees = ids('employeeId');
      if (employees.length > 0) this.referenceStore.resolveEmployeeNames(employees);
      const products = ids('productId');
      if (products.length > 0) this.referenceStore.resolveProducts(products);
      const warehouses = [...ids('warehouseId'), ...ids('sourceWarehouseId'), ...ids('destinationWarehouseId')];
      if (warehouses.length > 0) this.referenceStore.resolveWarehouses(warehouses);
      const suppliers = ids('supplierId');
      if (suppliers.length > 0) this.referenceStore.resolveSuppliers(suppliers);
      const families = [...ids('beneficiaryId'), ...ids('familyId')];
      if (families.length > 0) this.referenceStore.resolveBeneficiaries(families);
    });
  }
  protected readonly totalCount = computed(() => {
    if (!this.result.hasValue()) return 0;
    const v = this.result.value();
    return 'totalCount' in v ? v.totalCount : (v as BatchTraceReport).transactions.length;
  });

  protected readonly status = computed<ReportStatus>(() => {
    if (!this.canRun()) return 'idle';
    if (this.result.error()) return 'error';
    if (this.result.hasValue()) return 'ready';
    return 'loading';
  });

  private readonly cellText = (row: unknown, key: string): string => {
    const col = this.report()?.columns.find((c) => c.key === key);
    return col ? col.value(row, this.ctx()) : '';
  };

  /** No inventory report sends totals beyond its row count, so no metric tiles (UIA-R §R.3). */
  protected readonly vm = computed<ReportViewModel>(() => {
    const def = this.report();
    return {
      key: def?.key ?? this.reportKey(),
      title: def?.label ?? 'التقارير',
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
      totalCount: def && !def.notPaged ? this.totalCount() : undefined,
      printable: def?.printable,
    };
  });

  protected readonly exporting = signal(false);
  protected readonly exportError = signal<string | null>(null);
  protected readonly exportProgress = signal<{ readonly loaded: number; readonly total: number } | null>(null);

  /** M9 F11/R12: pages through `export: true` (the server's own export-aware cap) until every row is collected, showing
   * «جارٍ التصدير… x / y»; `notPaged` reports (only `batch-traceability`) return everything in one call. Uses the
   * applied filters only (never pending edits). */
  protected async exportCsv(): Promise<void> {
    const def = this.report();
    if (!def || !this.canRun() || !this.permissions.has(InventoryPermissions.Reports.Export)) return;
    this.exporting.set(true);
    this.exportError.set(null);
    this.exportProgress.set(null);
    try {
      const rows: unknown[] = [];
      if (def.notPaged) {
        const data = await firstValueFrom(def.fetch(this.api, this.buildRequestParams(def, false)));
        rows.push(...('items' in data ? data.items : (data as BatchTraceReport).transactions));
      } else {
        let page = 0;
        let total = Infinity;
        while (rows.length < total) {
          const params = { ...this.buildRequestParams(def, false), page, pageSize: 5000, export: true };
          const data = await firstValueFrom(def.fetch(this.api, params));
          const pageRows = 'items' in data ? data.items : (data as BatchTraceReport).transactions;
          total = 'totalCount' in data ? data.totalCount : pageRows.length;
          rows.push(...pageRows);
          this.exportProgress.set({ loaded: rows.length, total });
          if (pageRows.length === 0) break;
          page += 1;
        }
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
