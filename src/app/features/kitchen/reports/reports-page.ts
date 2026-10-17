import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { downloadCsv, toCsv } from '@core/csv/csv';
import { KitchenReportsApiService } from '@data/kitchen/kitchen-reports-api.service';
import { KitchenSeasonReportsApiService } from '@data/kitchen/kitchen-season-reports-api.service';
import { ProductionExtrasApiService } from '@data/kitchen/production-extras-api.service';
import { enumOptions } from '@util/enum-labels';
import type { KitchenReportPage } from '@data/kitchen/models/kitchen-report.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsDateRange } from '@ui/field/date-range';
import { dateRangeRoles } from '@util/date-filters';
import { AmsTable, TableColumn } from '@ui/table/table';
import { KITCHEN_REPORTS, KitchenReportCtx, findKitchenReport } from './report-registry';

const MODE_OPTIONS: readonly FieldOption[] = [
  { value: '', label: 'كل الأنواع' },
  { value: 'Beneficiaries', label: 'مستفيدون' },
  { value: 'Bulk', label: 'جماعي' },
];

/** M8 — `/kitchen/reports/:key` (K10). One generic page drives every Kitchen report (W6: + «الوجبات حسب الراعي»)
 * from `report-registry.ts`'s own config, mirroring `InventoryReportsPage`'s own shape exactly. */
@Component({
  selector: 'app-kitchen-reports-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsDateRange, AmsField, AmsTable],
  templateUrl: './reports-page.html',
  styleUrl: './reports-page.scss',
})
export class KitchenReportsPage {
  private readonly api = inject(KitchenReportsApiService);
  private readonly seasonApi = inject(KitchenSeasonReportsApiService);
  private readonly extrasApi = inject(ProductionExtrasApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly permissions = inject(PermissionService);
  protected readonly KitchenPermissions = KitchenPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly reports = KITCHEN_REPORTS;

  private readonly paramMap = toSignal(this.route.paramMap, { initialValue: this.route.snapshot.paramMap });
  private readonly queryMap = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  /** D1 (design v2): hosted by the Reports hub (`/reports?m=…&r=<key>`); `:key` is the pre-v2 `/kitchen/reports/:key` form. The
   * hub without `r` opens the report the old nav item opened (stock). */
  protected readonly reportKey = computed(() => this.paramMap().get('key') ?? this.queryMap().get('r') ?? 'stock');
  protected readonly report = computed(() => findKitchenReport(this.reportKey()));
  /** من/إلى pairs render as one `ams-date-range`; the params and query string stay two. */
  protected readonly rangeRoles = computed(() => dateRangeRoles(this.report()?.filters ?? []));

  protected readonly ctx = computed<KitchenReportCtx>(() => ({ referenceStore: this.referenceStore }));

  protected readonly kitchenOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل المطابخ' },
    ...[...this.referenceStore.kitchens().values()].map((k) => ({ value: k.id, label: k.nameAr })),
  ]);
  protected readonly productOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الأصناف' },
    ...[...this.referenceStore.products().values()].map((p) => ({ value: p.id, label: p.nameAr })),
  ]);
  protected readonly mealOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الوجبات' },
    ...[...this.referenceStore.meals().values()].map((m) => ({ value: m.id, label: m.nameAr })),
  ]);
  protected readonly beneficiaryOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل المستفيدين' },
    ...[...this.referenceStore.beneficiaries().values()].map((b) => ({ value: b.id, label: b.fullNameAr })),
  ]);
  protected readonly modeOptions = MODE_OPTIONS;

  protected optionsFor(kind: string): readonly FieldOption[] {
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
        return this.modeOptions;
      case 'extraReason':
        return [{ value: '', label: 'كل الأسباب' }, ...enumOptions('extraReason')];
      case 'extraCharge':
        return [{ value: '', label: 'الكل' }, ...enumOptions('extraCharge')];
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

  protected readonly canRun = computed(() => !!this.report());

  private buildRequestParams(def: NonNullable<ReturnType<typeof findKitchenReport>>): Record<string, unknown> {
    const values = this.filterValues();
    const params: Record<string, unknown> = { page: this.page(), pageSize: this.pageSize };
    for (const f of def.filters) {
      const raw = values[f.param];
      if (raw) params[f.param] = raw;
    }
    return params;
  }

  protected readonly result = rxResource<KitchenReportPage<unknown>, { def: NonNullable<ReturnType<typeof findKitchenReport>>; params: Record<string, unknown> } | undefined>({
    params: () => {
      const def = this.report();
      if (!def) return undefined;
      return { def, params: this.buildRequestParams(def) };
    },
    stream: ({ params }) => params.def.fetch(this.api, params.params, this.seasonApi, this.extrasApi),
  });

  /** M9 F10/R11: see `InventoryReportsPage`'s identical comment — `.value()` throws in the error
   * state, so every read is guarded by `hasValue()` first. */
  protected readonly resultError = computed(() => {
    const error = this.result.error();
    if (!error) return null;
    return error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ أثناء تحميل التقرير.';
  });
  protected readonly items = computed<readonly unknown[]>(() => (this.result.hasValue() ? this.result.value().items : []));
  protected readonly totalCount = computed(() => (this.result.hasValue() ? this.result.value().totalCount : 0));
  /** KXW-4: an optional totals line (the extras report). */
  protected readonly summary = computed(() => {
    const def = this.report();
    return def?.summary && this.result.hasValue() ? def.summary(this.result.value()) : null;
  });

  /** W12: a caller without the whole product / beneficiary / employee lists (e.g. Cook, no `Inventory.Products.View`)
   * gets the names of the rows on screen through the ReferenceStore's `?ids=` lookups — never a raw id in a cell. */
  private readonly resolveRowNames = effect(() => {
    const ids = { productId: new Set<string>(), beneficiaryId: new Set<string>(), employeeId: new Set<string>() };
    for (const row of this.items()) {
      const r = row as Record<string, unknown>;
      for (const key of Object.keys(ids) as (keyof typeof ids)[]) if (typeof r[key] === 'string') ids[key].add(r[key]);
    }
    if (ids.productId.size) this.referenceStore.resolveProducts([...ids.productId]);
    if (ids.beneficiaryId.size) this.referenceStore.resolveBeneficiaries([...ids.beneficiaryId]);
    if (ids.employeeId.size) this.referenceStore.resolveEmployeeNames([...ids.employeeId]);
  });
  protected readonly pageCount = computed(() => Math.max(1, Math.ceil(this.totalCount() / this.pageSize)));

  protected readonly columns = computed<readonly TableColumn[]>(() => (this.report()?.columns ?? []).map((c) => ({ key: c.key, label: c.label })));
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

  /** M9 F11/R12 — see `InventoryReportsPage.exportCsv`'s identical comment; every Kitchen report is
   * paged (no `notPaged` variant here), so this is always the loop. */
  protected async exportCsv(): Promise<void> {
    const def = this.report();
    if (!def) return;
    this.exporting.set(true);
    this.exportError.set(null);
    this.exportProgress.set(null);
    try {
      if (def.serverCsv) {
        // W13: the server's CSV (its Arabic labels), downloaded through core/http/download.ts
        await def.serverCsv(this.extrasApi, this.buildRequestParams(def));
        return;
      }
      const rows: unknown[] = [];
      let page = 0;
      let total = Infinity;
      while (rows.length < total) {
        const params = { ...this.buildRequestParams(def), page, pageSize: 5000, export: true };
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
