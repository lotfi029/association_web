import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, InventoryPermissions } from '@core/permissions/permissions';
import { downloadCsv, toCsv } from '@core/csv/csv';
import { BeneficiaryLookupsApiService } from '@data/beneficiaries/beneficiary-lookups-api.service';
import { InventoryReportsApiService } from '@data/inventory/reports-api.service';
import type { BatchTraceReport, ReportPage } from '@data/inventory/models/report.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsTable, TableColumn } from '@ui/table/table';
import { INVENTORY_REPORTS, ReportCtx, findInventoryReport } from './report-registry';

const TRANSACTION_TYPE_OPTIONS: readonly FieldOption[] = [
  { value: '', label: 'كل الأنواع' },
  { value: 'Receipt', label: 'استلام' },
  { value: 'Distribution', label: 'توزيع' },
  { value: 'Transfer', label: 'تحويل' },
  { value: 'Adjustment', label: 'تسوية' },
  { value: 'Return', label: 'مرتجع' },
  { value: 'Reversal', label: 'عكس حركة' },
  { value: 'KitchenIssue', label: 'صرف للمطبخ' },
  { value: 'KitchenReturn', label: 'استرجاع من مطبخ' },
];
const SUPPLIER_TYPE_OPTIONS: readonly FieldOption[] = [
  { value: '', label: 'كل الأنواع' },
  { value: 'Vendor', label: 'مورد' },
  { value: 'DonorOrganisation', label: 'متبرع مؤسسي' },
  { value: 'DonorIndividual', label: 'متبرع فرد' },
  { value: 'Government', label: 'جهة حكومية' },
  { value: 'Other', label: 'أخرى' },
];
const ADJUSTMENT_REASON_OPTIONS: readonly FieldOption[] = [
  { value: '', label: 'كل الأسباب' },
  { value: 'Damaged', label: 'تالف' },
  { value: 'Lost', label: 'مفقود' },
  { value: 'Expired', label: 'منتهي الصلاحية' },
  { value: 'PhysicalCountDifference', label: 'فرق جرد فعلي' },
  { value: 'DataEntryError', label: 'خطأ إدخال بيانات' },
  { value: 'TransitLoss', label: 'خسارة نقل (تلقائي)' },
  { value: 'Other', label: 'غير ذلك' },
];
const TRANSFER_STATUS_OPTIONS: readonly FieldOption[] = [
  { value: '', label: 'كل الحالات' },
  { value: 'Draft', label: 'مسودة' },
  { value: 'Dispatched', label: 'مُرسل' },
  { value: 'Received', label: 'مستلم' },
  { value: 'Cancelled', label: 'ملغي' },
];

/** M8 — `/inventory/reports/:key` (FR-RPT-001..013). One generic page drives every one of the 13
 * reports from `report-registry.ts`'s own config — filters, a paged table, and a permission-gated
 * CSV export (`Inventory.Reports.Export`), rather than 13 near-identical bespoke components. */
@Component({
  selector: 'app-inventory-reports-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsTable],
  templateUrl: './reports-page.html',
  styleUrl: './reports-page.scss',
})
export class InventoryReportsPage {
  private readonly api = inject(InventoryReportsApiService);
  private readonly beneficiaryLookups = inject(BeneficiaryLookupsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly reports = INVENTORY_REPORTS;

  private readonly paramMap = toSignal(this.route.paramMap, { initialValue: this.route.snapshot.paramMap });
  private readonly queryMap = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  /** D1 (design v2): hosted by the Reports hub (`/reports?m=…&r=<key>`); `:key` is the pre-v2 `/inventory/reports/:key` form. The
   * hub without `r` opens the report the old nav item opened (current-stock). */
  protected readonly reportKey = computed(() => this.paramMap().get('key') ?? this.queryMap().get('r') ?? 'current-stock');
  protected readonly report = computed(() => findInventoryReport(this.reportKey()));

  protected readonly ctx = computed<ReportCtx>(() => ({ referenceStore: this.referenceStore }));

  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل المخازن' },
    ...[...this.referenceStore.warehouses().values()].map((w) => ({ value: w.id, label: w.nameAr })),
  ]);
  protected readonly supplierOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الموردين' },
    ...[...this.referenceStore.suppliers().values()].map((s) => ({ value: s.id, label: s.nameAr })),
  ]);
  protected readonly categoryOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الفئات' },
    ...[...this.referenceStore.categories().values()].map((c) => ({ value: c.id, label: c.nameAr })),
  ]);
  protected readonly productOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الأصناف' },
    ...[...this.referenceStore.products().values()].map((p) => ({ value: p.id, label: p.nameAr })),
  ]);
  protected readonly beneficiaryOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'اختر مستفيدًا' },
    ...[...this.referenceStore.beneficiaries().values()].map((b) => ({ value: b.id, label: b.fullNameAr })),
  ]);
  protected readonly caseTypeOptions = signal<readonly FieldOption[]>([{ value: '', label: 'كل الأنواع' }]);
  protected readonly transactionTypeOptions = TRANSACTION_TYPE_OPTIONS;
  protected readonly supplierTypeOptions = SUPPLIER_TYPE_OPTIONS;
  protected readonly adjustmentReasonOptions = ADJUSTMENT_REASON_OPTIONS;
  protected readonly transferStatusOptions = TRANSFER_STATUS_OPTIONS;

  protected optionsFor(kind: string): readonly FieldOption[] {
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
      case 'caseType':
        return this.caseTypeOptions();
      case 'transactionType':
        return this.transactionTypeOptions;
      case 'supplierType':
        return this.supplierTypeOptions;
      case 'adjustmentReason':
        return this.adjustmentReasonOptions;
      case 'transferStatus':
        return this.transferStatusOptions;
      default:
        return [];
    }
  }

  protected readonly filterValues = signal<Record<string, string>>({});
  protected readonly page = signal(0);
  protected readonly pageSize = 50;

  protected navigateTo(key: string): void {
    this.filterValues.set({});
    this.page.set(0);
    // D1: stay in the hub, keeping its module (`m`); drop the previous report's filters.
    void this.router.navigate([], { relativeTo: this.route, queryParams: { m: this.queryMap().get('m'), r: key } });
  }

  protected updateFilter(param: string, value: string): void {
    this.filterValues.set({ ...this.filterValues(), [param]: value });
    this.page.set(0);
  }

  protected readonly canRun = computed(() => {
    const def = this.report();
    if (!def) return false;
    const values = this.filterValues();
    return def.filters.filter((f) => f.required).every((f) => values[f.param]);
  });

  private buildRequestParams(def: NonNullable<ReturnType<typeof findInventoryReport>>): Record<string, unknown> {
    const values = this.filterValues();
    const params: Record<string, unknown> = def.notPaged ? {} : { page: this.page(), pageSize: this.pageSize };
    for (const f of def.filters) {
      const raw = values[f.param];
      if (raw) params[f.param] = f.kind === 'checkbox' ? raw === 'true' : f.kind === 'number' ? Number(raw) : raw;
    }
    return params;
  }

  protected readonly result = rxResource<ReportPage<unknown> | BatchTraceReport, { def: NonNullable<ReturnType<typeof findInventoryReport>>; params: Record<string, unknown> } | undefined>({
    params: () => {
      const def = this.report();
      if (!def || !this.canRun()) return undefined;
      return { def, params: this.buildRequestParams(def) };
    },
    stream: ({ params }) => params.def.fetch(this.api, params.params),
  });

  /** M9 F10/R11: `.value()` throws while the resource is in its error state — every read of it
   * must be guarded by `hasValue()` first (or, for a template branch, by checking `resultError()`
   * before falling through to a "read the value" branch), never called bare. */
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

  /** Several report rows (`stock-movement`, `batch-traceability`) carry a raw `employeeId` their
   * own column renders through `ReferenceStore.employeeNames()` — the same batch-resolve cache
   * `TransactionsListPage` (M5) already uses, just triggered here instead of assuming it's
   * already warm. Without this, an id that was never resolved elsewhere in the session renders as
   * a raw GUID (caught live on `batch-traceability`, not assumed from reading the code alone). */
  constructor() {
    // W0 (web chain, found by the w0 walkthrough): `GET /api/case-types` is `Settings.View`-gated, which the
    // InventoryManager doesn't hold (403 on every report open). The role-safe echo
    // `/api/beneficiaries/lookups/case-types` (`Inventory.Beneficiaries.View`) is read instead, and only by a caller
    // who holds that; anyone else simply gets no case-type filter options (never a 403).
    if (this.permissions.has(BeneficiariesPermissions.Beneficiaries.View)) {
      firstValueFrom(this.beneficiaryLookups.caseTypeLookups()).then((rows) => {
        this.caseTypeOptions.set([{ value: '', label: 'كل الأنواع' }, ...rows.map((r) => ({ value: r.id, label: r.nameAr }))]);
      });
    }
    effect(() => {
      const ids = [...new Set(this.items().map((row) => (row as { employeeId?: string }).employeeId).filter((id): id is string => !!id))];
      if (ids.length > 0) this.referenceStore.resolveEmployeeNames(ids);
    });
  }
  protected readonly totalCount = computed(() => {
    if (!this.result.hasValue()) return 0;
    const v = this.result.value();
    return 'totalCount' in v ? v.totalCount : (v as BatchTraceReport).transactions.length;
  });
  protected readonly pageCount = computed(() => Math.max(1, Math.ceil(this.totalCount() / this.pageSize)));

  protected readonly columns = computed<readonly TableColumn[]>(() => (this.report()?.columns ?? []).map((c) => ({ key: c.key, label: c.label })));
  /** Report rows have no shared id field across 13 differently-shaped reports, and this table
   * never enables `[selectable]` (identity is only ever used for `trackBy`-style diffing), so a
   * stable content hash is a fine substitute for a real key. */
  protected readonly rowId = (row: unknown) => JSON.stringify(row);
  protected readonly cellText = (row: unknown, key: string): string => {
    const def = this.report();
    const col = def?.columns.find((c) => c.key === key);
    return col ? col.value(row, this.ctx()) : '';
  };

  protected nextPage(): void {
    if (this.page() + 1 < this.pageCount()) this.page.update((p) => p + 1);
  }
  protected prevPage(): void {
    if (this.page() > 0) this.page.update((p) => p - 1);
  }

  protected readonly exporting = signal(false);
  protected readonly exportError = signal<string | null>(null);
  protected readonly exportProgress = signal<{ readonly loaded: number; readonly total: number } | null>(null);

  /** M9 F11/R12: a single `pageSize: 5000` request silently dropped every row past 5,000 — this
   * now pages through `export: true` (the server's own export-aware cap) until every row is
   * collected, showing "جارٍ التصدير… x / y" as it goes. `notPaged` reports (only
   * `batch-traceability`) already return everything in one call, so they skip the loop entirely. */
  protected async exportCsv(): Promise<void> {
    const def = this.report();
    if (!def || !this.canRun()) return;
    this.exporting.set(true);
    this.exportError.set(null);
    this.exportProgress.set(null);
    try {
      const rows: unknown[] = [];
      if (def.notPaged) {
        const params = { ...this.buildRequestParams(def), page: undefined, pageSize: undefined };
        const data = await firstValueFrom(def.fetch(this.api, params));
        rows.push(...('items' in data ? data.items : (data as BatchTraceReport).transactions));
      } else {
        let page = 0;
        let total = Infinity;
        while (rows.length < total) {
          const params = { ...this.buildRequestParams(def), page, pageSize: 5000, export: true };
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
