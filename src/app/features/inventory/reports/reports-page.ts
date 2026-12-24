import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, linkedSignal, signal, untracked } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { reportCategory } from '@core/nav/ia';
import { injectRecordOpener } from '@core/nav/record-window';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import { ReportQuery } from '@core/report/report-query';
import { downloadCsv, toCsv } from '@core/csv/csv';
import { XlsxExportInfo, downloadXlsxFromCsv, fileNameFrom, saveBlob } from '@core/http/download';
import { InventoryReportsApiService } from '@data/inventory/reports-api.service';
import type { ReportPage } from '@data/inventory/models/report.model';
import type { LowStockRow } from '@data/inventory/models/stock-report.model';
import type { KitchenWarehouseItem } from '@data/kitchen/models/kv2.model';
import { inventoryOrderStores, kitchenOrderStores } from '@data/kitchen/purchase-order-stores';
import { NameIds, ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsIcon } from '@ui/icon/icon';
import type { FieldOption } from '@ui/field/field';
import { AmsReportShell, ReportStatus } from '@ui/report-shell/report-shell';
import { readAllRows } from '@ui/report-shell/read-all-rows';
import type {
  ReportCellVm,
  ReportFilterKind,
  ReportFilterVm,
  ReportViewModel,
} from '@ui/report-shell/report-view-model';
import { LowStockOrder, type LowStockStore } from './low-stock-order';
import { ReportDef, ReportFilterDef, ReportCtx, findInventoryReport } from './report-registry';
import { enumOptions } from '@util/enum-labels';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';
import type { SortValue } from '@util/sort-rows';

const VOUCHER_TYPE_OPTIONS: readonly FieldOption[] = [
  { value: '', label: 'كل الحركات' },
  ...enumOptions('voucherType'),
];
const GROUP_BY_OPTIONS: readonly FieldOption[] = [
  { value: '', label: 'الصنف' },
  { value: 'template', label: 'القالب (مجموع متغيراته)' },
  { value: 'group', label: 'القسم' },
  { value: 'warehouse', label: 'المخزن' },
];
const RECEIPT_KIND_OPTIONS: readonly FieldOption[] = [
  { value: '', label: 'الكل' },
  ...enumOptions('receiptKind'),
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

/** M8 — the inventory reports, one generic screen over `report-registry.ts` (INV3-W5: the five V3 reports + lending). UIA-R: an adapter from
 * the registry to `ams-report-shell` — the filters live in the URL (`f.<param>`, applied as they change), the page is
 * 1-based on screen and 0-based on the wire (`ReportQuery.wirePage()`), and the CSV export (`Inventory.Reports.Export`)
 * pages through the server's export cap as before. */
@Component({
  selector: 'app-inventory-reports-page',
  imports: [AmsButton, AmsIcon, AmsReportShell, LowStockOrder],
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
      [readAll]="readAll"
      [embedded]="!!fixedKey()"
      (exportCsv)="exportCsv()"
      (exportXlsx)="exportXlsx($event)"
    >
      @if (canOrder()) {
        <ams-button reportActions size="sm" popup="dialog" [disabled]="status() !== 'ready'" (click)="ordering.set(true)" data-testid="report-order">
          <ams-icon name="package" [size]="16" />أمر شراء
        </ams-button>
      }
    </ams-report-shell>
    @if (canOrder() && ordering()) {
      <app-low-stock-order [stores]="orderStores()" [readAll]="readAll" (closed)="ordering.set(false)" />
    }
  `,
})
export class InventoryReportsPage {
  private readonly api = inject(InventoryReportsApiService);
  private readonly http = inject(HttpClient);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly route = inject(ActivatedRoute);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly category = reportCategory('inventory');

  private readonly paramMap = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  private readonly queryMap = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  /** Hosted by the Reports hub (`/reports?m=inventory&r=<key>`); `:key` is the pre-v2 `/inventory/reports/:key` form. */
  /** INV3-W5: «الأرصدة والحركة» embeds one report by key (its own filters still live in the URL). */
  readonly fixedKey = input<string | null>(null);
  protected readonly reportKey = computed(
    () =>
      this.fixedKey() ?? this.paramMap().get('key') ?? this.queryMap().get('r') ?? 'stock-balance',
  );
  protected readonly report = computed(() => findInventoryReport(this.reportKey()));

  protected readonly ctx = computed<ReportCtx>(() => ({ referenceStore: this.referenceStore, applied: this.query.applied() }));

  private readonly warehouseOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل المخازن' },
    // INV2-S8: the warehouse map now names kitchen stores too; the reports' picker stays the main warehouses (active or not).
    ...[...this.referenceStore.warehouses().values()]
      .filter((w) => !w.isKitchenStore)
      .map((w) => ({ value: w.id, label: w.nameAr })),
  ]);
  private readonly supplierOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الموردين' },
    ...[...this.referenceStore.suppliers().values()].map((s) => ({ value: s.id, label: s.nameAr })),
  ]);
  private readonly categoryOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الأقسام' },
    ...this.referenceStore.categoryOptions(),
  ]);
  private readonly templateOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل القوالب' },
    ...[...this.referenceStore.items().values()]
      .filter((i) => i.kind === 'Template')
      .map((i) => ({ value: i.id, label: i.nameAr })),
  ]);
  private readonly productOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الأصناف' },
    ...[...this.referenceStore.items().values()].map((p) => ({ value: p.id, label: p.nameAr })),
  ]);
  private readonly beneficiaryOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الأسر' },
    ...[...this.referenceStore.beneficiaries().values()].map((b) => ({
      value: b.id,
      label: b.fullNameAr,
    })),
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
      case 'template':
        return this.templateOptions();
      case 'voucherType':
        return VOUCHER_TYPE_OPTIONS;
      case 'groupBy':
        return GROUP_BY_OPTIONS;
      case 'receiptKind':
        return RECEIPT_KIND_OPTIONS;
      default:
        return [];
    }
  }

  protected readonly query: ReportQuery = new ReportQuery({
    report: () => this.reportKey(),
    params: () => this.report()?.filters.map((f) => f.param) ?? [],
    total: () => this.totalCount(),
    maxPageSize: () => this.report()?.maxPageSize,
    // CAT: a `defaultOn` checkbox is on until the user turns it off.
    defaultFor: (param) =>
      this.report()?.filters.find((f) => f.param === param)?.defaultOn ? 'true' : '',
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
    // INV3-W5 (AF-7): a report the hub lists under Reports.View also runs for its `alsoAllowed` (the embedded balance/ledger).
    if (
      !def.permission &&
      def.alsoAllowed &&
      !this.permissions.hasAny(['Inventory.Reports.View', ...def.alsoAllowed])
    )
      return false;
    const applied = this.query.applied();
    return def.requires.every((p) => !!applied[p]);
  });

  private buildRequestParams(def: ReportDef, paged: boolean): Record<string, unknown> {
    const applied = this.query.applied();
    const params: Record<string, unknown> =
      paged && !def.notPaged ? { ...this.query.wirePage() } : {};
    for (const f of def.filters) {
      const raw = applied[f.param];
      if (f.defaultOn) params[f.param] = raw === 'true';
      else if (raw)
        params[f.param] =
          f.kind === 'checkbox' ? raw === 'true' : f.kind === 'number' ? Number(raw) : raw;
    }
    return params;
  }

  protected readonly result = safeRxResource<
    ReportPage<unknown>,
    { def: ReportDef; params: Record<string, unknown> } | undefined
  >({
    params: () => {
      const def = this.report();
      if (!def || !this.canRun() || (!def.notPaged && !this.query.sizeReady())) return undefined;
      return { def, params: this.buildRequestParams(def, true) };
    },
    stream: ({ params }) => params.def.fetch(this.api, params.params),
  });

  /** M9 F10/R11: `.value()` throws while the resource is in its error state — every read is guarded by `hasValue()`. */
  protected readonly resultError = computed(() => {
    const error = this.result.error();
    return error ? this.messageOf(error) : null;
  });
  private messageOf(error: unknown): string {
    return error instanceof HttpErrorResponse
      ? this.errorDisplay.messageFor(error)
      : 'حدث خطأ أثناء تحميل التقرير.';
  }
  protected readonly items = computed<readonly unknown[]>(() => {
    if (!this.result.hasValue()) return [];
    return this.result.value().items;
  });

  constructor() {
    effect(() => {
      const ids = this.nameIds(this.items());
      if (ids.employees.length > 0) this.referenceStore.resolveEmployeeNames(ids.employees);
      if (ids.items.length > 0) this.referenceStore.resolveItems(ids.items);
      if (ids.warehouses.length > 0) this.referenceStore.resolveWarehouses(ids.warehouses);
      if (ids.suppliers.length > 0) this.referenceStore.resolveSuppliers(ids.suppliers);
      if (ids.beneficiaries.length > 0) this.referenceStore.resolveBeneficiaries(ids.beneficiaries);
    });
  }

  /** RVF (R1): report rows (the lending ones) carry raw ids; every id kind is resolved through the lookups (a role without
   * the whole list, or the list still loading, read the GUID before). */
  private nameIds(items: readonly unknown[]): NameIds {
    const rows = items as readonly Record<string, unknown>[];
    const ids = (key: string): string[] => [
      ...new Set(
        rows.map((r) => r[key]).filter((v): v is string => typeof v === 'string' && !!v),
      ),
    ];
    return {
      employees: ids('employeeId'),
      items: ids('productId'),
      warehouses: [...ids('warehouseId'), ...ids('sourceWarehouseId'), ...ids('destinationWarehouseId')],
      suppliers: ids('supplierId'),
      beneficiaries: [...ids('beneficiaryId'), ...ids('familyId')],
    };
  }
  protected readonly totalCount = computed(() => {
    if (!this.result.hasValue()) return 0;
    return this.result.value().totalCount;
  });

  protected readonly status = computed<ReportStatus>(() => {
    if (!this.canRun()) return 'idle';
    if (this.result.error()) return 'error';
    if (this.result.hasValue()) return 'ready';
    return 'loading';
  });

  private readonly openerOf = injectRecordOpener();
  private readonly cell = (row: unknown, key: string): ReportCellVm => {
    const col = this.report()?.columns.find((c) => c.key === key);
    if (!col) return { text: '' };
    const open = this.openerOf(col.record?.(row, this.ctx()), () => void this.result.reload());
    return { text: col.value(row, this.ctx()), code: col.code?.(row), tone: col.tone?.(row), open };
  };
  private readonly sortValue = (row: unknown, key: string): SortValue => {
    const col = this.report()?.columns.find((c) => c.key === key);
    return col?.csvValue ? col.csvValue(row, this.ctx()) : col?.value(row, this.ctx());
  };

  /** INV3-W5: metric tiles only from the API's own totals (`ReportPage.meta`: the ledger's opening line, the balance's
   * total value), never a sum of the rows on screen (UIA-R §R.3). */
  private readonly metrics = computed(() => {
    const def = this.report();
    if (!def?.metrics || !this.result.hasValue()) return undefined;
    return def.metrics(this.result.value().meta ?? {});
  });

  protected readonly vm = computed<ReportViewModel>(() => {
    const def = this.report();
    return {
      key: def?.key ?? this.reportKey(),
      title: def?.label ?? 'التقارير',
      description: def?.description ?? '',
      filters: this.filterVms(),
      metrics: this.metrics(),
      hasMetrics: !!def?.metrics,
      tables: [
        {
          columns: (def?.columns ?? []).map((c) => ({ key: c.key, label: c.label })),
          rows: this.items(),
          cell: this.cell,
          sortValue: this.sortValue,
          empty: 'لا توجد بيانات مطابقة.',
        },
      ],
      totalCount: def && !def.notPaged ? this.totalCount() : undefined,
      printable: def?.printable,
    };
  });

  /** Every row for the paper, with their names: the store has only asked for the ones on screen. */
  protected readonly readAll = readAllRows(
    () => {
      const def = this.report();
      if (!def || !this.canRun()) return null;
      const params = this.buildRequestParams(def, false);
      return {
        table: this.vm().tables[0],
        firstPage: 0,
        fetchPage: (page, pageSize) => firstValueFrom(def.fetch(this.api, { ...params, page, pageSize })),
        ready: (rows) => this.referenceStore.loadNames(this.nameIds(rows)),
      };
    },
    (error) => this.messageOf(error),
  );

  // ─── «أمر شراء» (low stock) ───
  private readonly scopeStore = inject(ScopeStore);
  private readonly startsOrders = computed(() => this.canRun() && !!this.report()?.purchaseOrder);
  private readonly kitchenWarehouses = safeHttpResource<readonly KitchenWarehouseItem[]>(() =>
    this.startsOrders() && this.permissions.has(KitchenPermissions.Purchases.Manage) ? '/api/kitchen/warehouses' : undefined,
  );
  /** The warehouses the caller may order for, by the check of the purchase-orders page, each with the side its order is
   * managed from. The inventory side also needs that page's `PurchaseOrders.View`: without it the order could not open. */
  protected readonly orderStores = computed<ReadonlyMap<string, LowStockStore>>(() => {
    const kitchen = this.kitchenWarehouses.hasValue() ? kitchenOrderStores(this.permissions, this.kitchenWarehouses.value()) : [];
    const main = this.permissions.has(InventoryPermissions.PurchaseOrders.View) ? inventoryOrderStores(this.permissions, this.scopeStore) : [];
    const stores = new Map<string, LowStockStore>(main.map((s) => [s.id, { ...s, side: 'inventory' }]));
    for (const s of kitchen) if (!stores.has(s.id)) stores.set(s.id, { ...s, side: 'kitchen' });
    return stores;
  });
  protected readonly canOrder = computed(() => {
    if (!this.startsOrders()) return false;
    const stores = this.orderStores();
    const asked = this.query.applied()['warehouseId'];
    if (asked ? !stores.has(asked) : stores.size === 0) return false;
    // Once the rows are in, one of them has to be in such a warehouse; the rows of the other pages are not known here.
    const rows = this.items() as readonly LowStockRow[];
    return this.status() !== 'ready' || rows.length < this.totalCount() || rows.some((r) => stores.has(r.warehouseId));
  });
  /** Closed again whenever the report or its filters change. */
  protected readonly ordering = linkedSignal<unknown, boolean>({
    source: () => [this.reportKey(), this.query.applied()],
    computation: () => false,
  });
  private readonly loadScope = effect(() => {
    if (this.startsOrders() && this.permissions.has(InventoryPermissions.PurchaseOrders.Manage)) untracked(() => this.scopeStore.ensureWarehouseScopeLoaded());
  });

  protected readonly exporting = signal(false);  protected readonly exportError = signal<string | null>(null);
  protected readonly exportProgress = signal<{
    readonly loaded: number;
    readonly total: number;
  } | null>(null);

  /** M9 F11/R12: pages through `export: true` (the server's own export-aware cap) until every row is collected, showing
   * «جارٍ التصدير… x / y»; `notPaged` reports return everything in one call; a V3 report (`serverCsv`) downloads the
   * server's CSV. Uses the
   * applied filters only. */
  protected exportCsv(): Promise<void> {
    return this.export(null);
  }

  /** «تصدير Excel» (design B): a V3 report asks the server for `?format=xlsx`; a client-built CSV is sent to
   * `POST /api/exports/xlsx`, which returns the same styled sheet. */
  protected exportXlsx(info: XlsxExportInfo): Promise<void> {
    return this.export(info);
  }

  private async export(xlsx: XlsxExportInfo | null): Promise<void> {
    const def = this.report();
    if (!def || !this.canRun() || !this.permissions.has(InventoryPermissions.Reports.Export))
      return;
    this.exporting.set(true);
    this.exportError.set(null);
    this.exportProgress.set(null);
    try {
      // INV3: a V3 report downloads the server's own CSV (Arabic headers, every row, the formula guard).
      if (def.serverCsv && xlsx) {
        const res = await firstValueFrom(
          this.api.xlsx(def.serverCsv, this.buildRequestParams(def, false), xlsx),
        );
        saveBlob(
          res.body ?? new Blob([]),
          fileNameFrom(res.headers.get('Content-Disposition')) ?? `${def.key}.xlsx`,
        );
        return;
      }
      if (def.serverCsv) {
        const blob = await firstValueFrom(
          this.api.csv(def.serverCsv, this.buildRequestParams(def, false)),
        );
        saveBlob(blob, `${def.key}.csv`);
        return;
      }
      const rows: unknown[] = [];
      if (def.notPaged) {
        const data = await firstValueFrom(def.fetch(this.api, this.buildRequestParams(def, false)));
        rows.push(...data.items);
      } else {
        let page = 0;
        let total = Infinity;
        while (rows.length < total) {
          const params = {
            ...this.buildRequestParams(def, false),
            page,
            pageSize: 5000,
            export: true,
          };
          const data = await firstValueFrom(def.fetch(this.api, params));
          const pageRows = data.items;
          total = data.totalCount;
          rows.push(...pageRows);
          this.exportProgress.set({ loaded: rows.length, total });
          if (pageRows.length === 0) break;
          page += 1;
        }
      }
      const csv = toCsv(
        rows,
        def.columns.flatMap((c) => [
          ...(c.codeLabel ? [{ header: c.codeLabel, value: (r: unknown) => c.code?.(r) ?? '' }] : []),
          {
            header: c.label,
            value: (r: unknown) => (c.csvValue ? c.csvValue(r, this.ctx()) : c.value(r, this.ctx())),
          },
        ]),
      );
      if (xlsx) await downloadXlsxFromCsv(this.http, csv, { ...xlsx, fileName: def.key });
      else downloadCsv(`${def.key}.csv`, csv);
    } catch (error: unknown) {
      this.exportError.set(
        error instanceof HttpErrorResponse
          ? this.errorDisplay.messageFor(error)
          : 'حدث خطأ أثناء التصدير.',
      );
    } finally {
      this.exporting.set(false);
      this.exportProgress.set(null);
    }
  }
}
