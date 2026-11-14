import { Observable } from 'rxjs';
import { formatDateOnly, formatInstantCairo } from '@core/date/date';
import { money, number } from '@core/format/format';
import type { InventoryReportsApiService } from '@data/inventory/reports-api.service';
import type {
  AdjustmentReportRow,
  AidValueRow,
  BatchTraceReport,
  BatchTraceRow,
  BeneficiaryAssistanceRow,
  CurrentStockRow,
  DistributionReportRow,
  ExpiringStockRow,
  LowStockRow,
  ReportPage,
  StockMovementRow,
  SupplierCatalogueRow,
  SupplierHistoryRow,
  TransferReportRow,
} from '@data/inventory/models/report.model';
import type {
  LendingByDonorRow,
  LendingSummary,
  LendingUtilisationRow,
  RetirementSummary,
} from '@data/inventory/models/lending.model';
import type { ReferenceStore } from '@data/reference/reference-store';
import { enumLabel } from '@util/enum-labels';
import { docStatusPill } from '@ui/status-flow/status-flow';

/** Shared across every report column's own `value()` — the one place that knows how to turn an id
 * into a display name, so no report config repeats `referenceStore.items().get(...)`. */
export interface ReportCtx {
  readonly referenceStore: ReferenceStore;
}

export type ReportFilterKind =
  | 'warehouse'
  | 'supplier'
  | 'category'
  | 'product'
  | 'beneficiary'
  | 'date'
  | 'number'
  | 'checkbox'
  | 'text'
  | 'transactionType'
  | 'supplierType'
  | 'countReason'
  | 'transferStatus';

export interface ReportFilterDef {
  readonly param: string;
  readonly label: string;
  readonly kind: ReportFilterKind;
  readonly required?: boolean;
  /** CAT: a checkbox that is on while the URL names nothing; turning it off sends `false` explicitly. */
  readonly defaultOn?: boolean;
}

/** CAT (owner decision): a category filter takes its sub-categories with it unless this is turned off. */
const SUBCATEGORIES_FILTER: ReportFilterDef = {
  param: 'includeSubcategories',
  label: 'يشمل التصنيفات الفرعية',
  kind: 'checkbox',
  defaultOn: true,
};

export interface ReportColumnDef<TRow> {
  readonly key: string;
  readonly label: string;
  /** Method-shorthand signature, not a `readonly value: (row) => ...` property — TypeScript checks
   * method parameters bivariantly (the same reason `Array.prototype.forEach`'s callback is
   * polymorphic over element type), which lets a `ReportColumnDef<CurrentStockRow>` literal satisfy
   * `ReportColumnDef<unknown>` structurally below. A property-typed function would be checked
   * contravariantly instead and fail that same assignment — the difference is exactly this
   * shorthand, not a coincidence. */
  value(row: TRow, ctx: ReportCtx): string;
  /** M9 F11: CSV export's own value, when it must differ from the on-screen `value()` — every
   * quantity/money column sets this to the raw number (`r.quantity`, not `number(r.quantity)`'s
   * locale-formatted string), so the exported file opens as real numbers in Excel, sortable and
   * summable, not text. Falls back to `value()` for columns where the two are identical (names,
   * dates, labels). */
  csvValue?(row: TRow, ctx: ReportCtx): string | number | null;
}

/** `TRow` is intentionally erased to `unknown` at the array level — this registry is a rendering
 * table, not a typed API surface, and a heterogeneous array of differently-shaped reports has no
 * sound common supertype narrower than that; each report's own `columns`/`fetch` stay internally
 * consistent (checked once, at this literal's own definition site). */
export interface ReportDef {
  readonly key: string;
  readonly label: string;
  readonly description: string;
  /** UIA-R [W5]: the params the report does not run without — static, so the catalog reads it with no screen loaded
   * («يحتاج اختيار»); equals the filters marked `required` (checked in `report-registry.spec.ts`). */
  readonly requires: readonly string[];
  /** UIA-R: «طباعة» is offered (default true). */
  readonly printable?: boolean;
  readonly filters: readonly ReportFilterDef[];
  readonly columns: readonly ReportColumnDef<unknown>[];
  fetch(
    api: InventoryReportsApiService,
    params: Record<string, unknown>,
  ): Observable<ReportPage<unknown> | BatchTraceReport>;
  readonly notPaged?: boolean;
  /** LR: the report's own read permission when it is not `Inventory.Reports.View` (the catalog's `anyOf`). */
  readonly permission?: string;
}

/** RVF: the one label table (util/enum-labels `stockTransactionType`); an unknown type reads «—». */
function txTypeLabel(v: string): string {
  return enumLabel('stockTransactionType', v);
}

/** UOM: a row's unit name (from its batch); «—» while the list loads (R1). */
function unitName(ctx: ReportCtx, id: string | null | undefined): string {
  return (id && ctx.referenceStore.units().get(id)?.nameAr) || '—';
}
function productName(ctx: ReportCtx, id: string): string {
  return ctx.referenceStore.items().get(id)?.nameAr ?? '—'; // RVF (R1): never the id, the page resolves it
}
function warehouseName(ctx: ReportCtx, id: string | null): string {
  return id ? (ctx.referenceStore.warehouses().get(id)?.nameAr ?? '—') : '—';
}
function supplierName(ctx: ReportCtx, id: string | null): string {
  return id ? (ctx.referenceStore.suppliers().get(id)?.nameAr ?? '—') : '—';
}
function beneficiaryName(ctx: ReportCtx, id: string | null): string {
  return id ? (ctx.referenceStore.beneficiaries().get(id)?.fullNameAr ?? '—') : '—';
}
function categoryName(ctx: ReportCtx, id: string | null): string {
  return ctx.referenceStore.categoryPath(id);
}
function employeeName(ctx: ReportCtx, id: string): string {
  return ctx.referenceStore.employeeNames().get(id)?.fullNameAr ?? '—';
}

/** FR-RPT-001..013 — read verbatim from `Inventory.Contracts/Reports/ReportContracts.cs` and
 * `Inventory.Infrastructure/Endpoints/ReportEndpoints.cs`. */
export const INVENTORY_REPORTS: readonly ReportDef[] = [
  {
    key: 'current-stock',
    label: 'المخزون الحالي',
    description: 'كل دفعة برصيد موجب حاليًا، حسب المخزن.',
    requires: [],
    filters: [
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
      { param: 'supplierId', label: 'المورد', kind: 'supplier' },
      { param: 'categoryId', label: 'التصنيف', kind: 'category' },
      SUBCATEGORIES_FILTER,
      { param: 'productId', label: 'الصنف', kind: 'product' },
      { param: 'includeZero', label: 'تضمين الرصيد الصفري', kind: 'checkbox' },
    ],
    columns: [
      {
        key: 'product',
        label: 'الصنف',
        value: (r: CurrentStockRow, c) => productName(c, r.productId),
      },
      {
        key: 'warehouse',
        label: 'المخزن',
        value: (r: CurrentStockRow, c) => warehouseName(c, r.warehouseId),
      },
      {
        key: 'batchNumber',
        label: 'رقم الدفعة',
        value: (r: CurrentStockRow) => (r.batchNumber === '(none)' ? 'بدون دفعة' : r.batchNumber),
      },
      {
        key: 'expiryDate',
        label: 'تاريخ الانتهاء',
        value: (r: CurrentStockRow) => formatDateOnly(r.expiryDate),
      },
      {
        key: 'quantity',
        label: 'الكمية',
        value: (r: CurrentStockRow) => number(r.quantity),
        csvValue: (r: CurrentStockRow) => r.quantity,
      },
      {
        key: 'unit',
        label: 'الوحدة',
        value: (r: CurrentStockRow, c) => unitName(c, r.unitOfMeasureId),
      },
      {
        key: 'supplier',
        label: 'المورد',
        value: (r: CurrentStockRow, c) => supplierName(c, r.supplierId),
      },
      {
        key: 'unitValue',
        label: 'قيمة الوحدة',
        value: (r: CurrentStockRow) => money(r.unitValue),
        csvValue: (r: CurrentStockRow) => r.unitValue,
      },
    ],
    fetch: (api, p) => api.currentStock(p),
  },
  {
    key: 'stock-movement',
    label: 'حركة المخزون',
    description: 'سجل كل حركة رصيد — استلام، صرف، تحويل، تسوية، مرتجع.',
    requires: [],
    filters: [
      { param: 'fromDate', label: 'من تاريخ', kind: 'date' },
      { param: 'toDate', label: 'إلى تاريخ', kind: 'date' },
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
      { param: 'supplierId', label: 'المورد', kind: 'supplier' },
      { param: 'productId', label: 'الصنف', kind: 'product' },
      { param: 'transactionType', label: 'نوع الحركة', kind: 'transactionType' },
    ],
    columns: [
      {
        key: 'date',
        label: 'التاريخ',
        value: (r: StockMovementRow) => formatInstantCairo(r.transactionDate),
      },
      {
        key: 'product',
        label: 'الصنف',
        value: (r: StockMovementRow, c) => productName(c, r.productId),
      },
      {
        key: 'warehouse',
        label: 'المخزن',
        value: (r: StockMovementRow, c) => warehouseName(c, r.warehouseId),
      },
      {
        key: 'type',
        label: 'النوع',
        value: (r: StockMovementRow) => txTypeLabel(r.transactionType),
      },
      {
        key: 'quantity',
        label: 'الكمية',
        value: (r: StockMovementRow) => number(r.quantity),
        csvValue: (r: StockMovementRow) => r.quantity,
      },
      {
        key: 'unit',
        label: 'الوحدة',
        value: (r: StockMovementRow, c) => unitName(c, r.unitOfMeasureId),
      },
      {
        key: 'employee',
        label: 'بواسطة',
        value: (r: StockMovementRow, c) => employeeName(c, r.employeeId),
      },
    ],
    fetch: (api, p) => api.stockMovement(p),
  },
  {
    key: 'low-stock',
    label: 'أصناف تحت الحد الأدنى',
    description: 'رصيد كل مخزن أقل من الحد الأدنى المحدد للصنف.',
    requires: [],
    filters: [
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
      { param: 'categoryId', label: 'التصنيف', kind: 'category' },
      SUBCATEGORIES_FILTER,
    ],
    columns: [
      { key: 'product', label: 'الصنف', value: (r: LowStockRow, c) => productName(c, r.productId) },
      {
        key: 'warehouse',
        label: 'المخزن',
        value: (r: LowStockRow, c) => warehouseName(c, r.warehouseId),
      },
      {
        key: 'current',
        label: 'الرصيد الحالي',
        value: (r: LowStockRow) => number(r.currentQuantity),
        csvValue: (r: LowStockRow) => r.currentQuantity,
      },
      {
        key: 'minimum',
        label: 'الحد الأدنى',
        value: (r: LowStockRow) => number(r.minimumQuantity),
        csvValue: (r: LowStockRow) => r.minimumQuantity,
      },
    ],
    fetch: (api, p) => api.lowStock(p),
  },
  {
    key: 'expiring-stock',
    label: 'دفعات قاربت على الانتهاء',
    description: 'دفعات تنتهي صلاحيتها خلال عدد الأيام القادمة المحدد.',
    requires: [],
    filters: [
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
      { param: 'supplierId', label: 'المورد', kind: 'supplier' },
      { param: 'daysAhead', label: 'خلال (أيام)', kind: 'number' },
    ],
    columns: [
      {
        key: 'product',
        label: 'الصنف',
        value: (r: ExpiringStockRow, c) => productName(c, r.productId),
      },
      {
        key: 'warehouse',
        label: 'المخزن',
        value: (r: ExpiringStockRow, c) => warehouseName(c, r.warehouseId),
      },
      {
        key: 'batchNumber',
        label: 'رقم الدفعة',
        value: (r: ExpiringStockRow) => (r.batchNumber === '(none)' ? 'بدون دفعة' : r.batchNumber),
      },
      {
        key: 'expiryDate',
        label: 'تاريخ الانتهاء',
        value: (r: ExpiringStockRow) => formatDateOnly(r.expiryDate),
      },
      {
        key: 'quantity',
        label: 'الكمية',
        value: (r: ExpiringStockRow) => number(r.quantity),
        csvValue: (r: ExpiringStockRow) => r.quantity,
      },
      {
        key: 'unit',
        label: 'الوحدة',
        value: (r: ExpiringStockRow, c) => unitName(c, r.unitOfMeasureId),
      },
    ],
    fetch: (api, p) => api.expiringStock(p),
  },
  {
    key: 'supplier-history',
    label: 'سجل الموردين',
    description: 'كل استلام حسب المورد.',
    requires: [],
    filters: [
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
      { param: 'supplierId', label: 'المورد', kind: 'supplier' },
      { param: 'supplierType', label: 'نوع المورد', kind: 'supplierType' },
      { param: 'fromDate', label: 'من تاريخ', kind: 'date' },
      { param: 'toDate', label: 'إلى تاريخ', kind: 'date' },
    ],
    columns: [
      {
        key: 'receiptNumber',
        label: 'رقم الاستلام',
        value: (r: SupplierHistoryRow) => r.receiptNumber,
      },
      {
        key: 'supplier',
        label: 'المورد',
        value: (r: SupplierHistoryRow, c) => supplierName(c, r.supplierId),
      },
      {
        key: 'warehouse',
        label: 'المخزن',
        value: (r: SupplierHistoryRow, c) => warehouseName(c, r.warehouseId),
      },
      {
        key: 'date',
        label: 'التاريخ',
        value: (r: SupplierHistoryRow) => formatDateOnly(r.receiptDate),
      },
      {
        key: 'product',
        label: 'الصنف',
        value: (r: SupplierHistoryRow, c) => productName(c, r.productId),
      },
      {
        key: 'quantity',
        label: 'الكمية',
        value: (r: SupplierHistoryRow) => number(r.quantity),
        csvValue: (r: SupplierHistoryRow) => r.quantity,
      },
      {
        key: 'unit',
        label: 'الوحدة',
        value: (r: SupplierHistoryRow, c) => unitName(c, r.unitOfMeasureId),
      },
      {
        key: 'unitValue',
        label: 'قيمة الوحدة',
        value: (r: SupplierHistoryRow) => money(r.unitValue),
        csvValue: (r: SupplierHistoryRow) => r.unitValue,
      },
    ],
    fetch: (api, p) => api.supplierHistory(p),
  },
  {
    key: 'distributions',
    label: 'التوزيعات',
    description: 'كل صرف لمستفيد، حسب المخزن.',
    requires: [],
    filters: [
      { param: 'fromDate', label: 'من تاريخ', kind: 'date' },
      { param: 'toDate', label: 'إلى تاريخ', kind: 'date' },
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
      { param: 'supplierId', label: 'المورد', kind: 'supplier' },
      { param: 'productId', label: 'الصنف', kind: 'product' },
      // INV2-S8: the endpoint's parameter is `beneficiaryId` (a family id) — `familyId` was never read by the API.
      { param: 'beneficiaryId', label: 'المستفيد', kind: 'beneficiary' },
    ],
    columns: [
      { key: 'number', label: 'الرقم', value: (r: DistributionReportRow) => r.distributionNumber },
      {
        key: 'warehouse',
        label: 'المخزن',
        value: (r: DistributionReportRow, c) => warehouseName(c, r.warehouseId),
      },
      {
        key: 'beneficiary',
        label: 'المستفيد',
        value: (r: DistributionReportRow, c) => beneficiaryName(c, r.familyId),
      },
      {
        key: 'date',
        label: 'التاريخ',
        value: (r: DistributionReportRow) => formatDateOnly(r.distributionDate),
      },
      {
        key: 'product',
        label: 'الصنف',
        value: (r: DistributionReportRow, c) => productName(c, r.productId),
      },
      {
        key: 'quantity',
        label: 'الكمية',
        value: (r: DistributionReportRow) => number(r.quantity),
        csvValue: (r: DistributionReportRow) => r.quantity,
      },
      {
        key: 'unit',
        label: 'الوحدة',
        value: (r: DistributionReportRow, c) => unitName(c, r.unitOfMeasureId),
      },
    ],
    fetch: (api, p) => api.distributions(p),
  },
  {
    key: 'beneficiary-assistance',
    label: 'مساعدات مستفيد',
    description: 'كل ما صُرف لمستفيد واحد — المستفيد حقل مطلوب.',
    requires: ['familyId'],
    filters: [
      { param: 'familyId', label: 'المستفيد', kind: 'beneficiary', required: true },
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
      { param: 'supplierId', label: 'المورد', kind: 'supplier' },
      { param: 'fromDate', label: 'من تاريخ', kind: 'date' },
      { param: 'toDate', label: 'إلى تاريخ', kind: 'date' },
    ],
    columns: [
      {
        key: 'number',
        label: 'رقم التوزيع',
        value: (r: BeneficiaryAssistanceRow) => r.distributionNumber,
      },
      {
        key: 'date',
        label: 'التاريخ',
        value: (r: BeneficiaryAssistanceRow) => formatDateOnly(r.distributionDate),
      },
      {
        key: 'warehouse',
        label: 'المخزن',
        value: (r: BeneficiaryAssistanceRow, c) => warehouseName(c, r.warehouseId),
      },
      {
        key: 'product',
        label: 'الصنف',
        value: (r: BeneficiaryAssistanceRow, c) => productName(c, r.productId),
      },
      {
        key: 'quantity',
        label: 'الكمية',
        value: (r: BeneficiaryAssistanceRow) => number(r.quantity),
        csvValue: (r: BeneficiaryAssistanceRow) => r.quantity,
      },
      {
        key: 'unit',
        label: 'الوحدة',
        value: (r: BeneficiaryAssistanceRow, c) => unitName(c, r.unitOfMeasureId),
      },
    ],
    fetch: (api, p) => api.beneficiaryAssistance(p),
  },
  {
    key: 'aid-value',
    label: 'قيمة المساعدات',
    description: 'إجمالي قيمة ما وُزِّع، مجمّعًا حسب الفئة.',
    requires: [],
    filters: [
      { param: 'fromDate', label: 'من تاريخ', kind: 'date' },
      { param: 'toDate', label: 'إلى تاريخ', kind: 'date' },
      { param: 'categoryId', label: 'التصنيف', kind: 'category' },
      SUBCATEGORIES_FILTER,
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
      { param: 'supplierId', label: 'المورد', kind: 'supplier' },
    ],
    columns: [
      {
        key: 'category',
        label: 'التصنيف',
        value: (r: AidValueRow, c) => categoryName(c, r.categoryId),
      },
      {
        key: 'valuedQty',
        label: 'كمية مُقيَّمة',
        value: (r: AidValueRow) => number(r.valuedQuantity),
        csvValue: (r: AidValueRow) => r.valuedQuantity,
      },
      {
        key: 'totalValue',
        label: 'إجمالي القيمة',
        value: (r: AidValueRow) => money(r.totalValue),
        csvValue: (r: AidValueRow) => r.totalValue,
      },
      {
        key: 'unvaluedQty',
        label: 'كمية غير مُقيَّمة',
        value: (r: AidValueRow) => number(r.unvaluedQuantity),
        csvValue: (r: AidValueRow) => r.unvaluedQuantity,
      },
    ],
    fetch: (api, p) => api.aidValue(p),
  },
  {
    key: 'adjustments',
    // INV2-S8: the report reads the stock counts now (API S4) — the reasons are the count's (old names are aliases).
    label: 'الجرد والتسويات',
    description: 'كل جرد — السبب والفرق الإجمالي وعدد البنود.',
    requires: [],
    filters: [
      { param: 'fromDate', label: 'من تاريخ', kind: 'date' },
      { param: 'toDate', label: 'إلى تاريخ', kind: 'date' },
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
      { param: 'supplierId', label: 'المورد', kind: 'supplier' },
      { param: 'reason', label: 'السبب', kind: 'countReason' },
    ],
    columns: [
      { key: 'number', label: 'الرقم', value: (r: AdjustmentReportRow) => r.adjustmentNumber },
      {
        key: 'warehouse',
        label: 'المخزن',
        value: (r: AdjustmentReportRow, c) => warehouseName(c, r.warehouseId),
      },
      {
        key: 'date',
        label: 'التاريخ',
        value: (r: AdjustmentReportRow) => formatDateOnly(r.adjustmentDate),
      },
      {
        key: 'reason',
        label: 'السبب',
        value: (r: AdjustmentReportRow) => enumLabel('countReason', r.reason),
      },
      {
        key: 'status',
        label: 'الحالة',
        value: (r: AdjustmentReportRow) => docStatusPill(r.status).label,
      },
      {
        key: 'difference',
        label: 'إجمالي الفرق',
        value: (r: AdjustmentReportRow) => number(r.totalDifference),
        csvValue: (r: AdjustmentReportRow) => r.totalDifference,
      },
      {
        key: 'lineCount',
        label: 'عدد البنود',
        value: (r: AdjustmentReportRow) => String(r.lineCount),
      },
    ],
    fetch: (api, p) => api.adjustments(p),
  },
  {
    key: 'transfers',
    label: 'التحويلات',
    description: 'كل تحويل بين مخزنين.',
    requires: [],
    filters: [
      { param: 'fromDate', label: 'من تاريخ', kind: 'date' },
      { param: 'toDate', label: 'إلى تاريخ', kind: 'date' },
      { param: 'sourceWarehouseId', label: 'من مخزن', kind: 'warehouse' },
      { param: 'destinationWarehouseId', label: 'إلى مخزن', kind: 'warehouse' },
      // M9 F13/R13: `GetTransferReportQuery` also takes a plain `warehouseId` (either side) and a
      // `supplierId` — both real server params the filter list was missing.
      { param: 'warehouseId', label: 'أي مخزن (مصدر أو وجهة)', kind: 'warehouse' },
      { param: 'supplierId', label: 'المورد', kind: 'supplier' },
      { param: 'status', label: 'الحالة', kind: 'transferStatus' },
    ],
    columns: [
      { key: 'number', label: 'الرقم', value: (r: TransferReportRow) => r.transferNumber },
      {
        key: 'source',
        label: 'من مخزن',
        value: (r: TransferReportRow, c) => warehouseName(c, r.sourceWarehouseId),
      },
      {
        key: 'destination',
        label: 'إلى مخزن',
        value: (r: TransferReportRow, c) => warehouseName(c, r.destinationWarehouseId),
      },
      {
        key: 'status',
        label: 'الحالة',
        value: (r: TransferReportRow) => docStatusPill(r.status).label,
      },
      {
        key: 'dispatchDate',
        label: 'تاريخ الإرسال',
        value: (r: TransferReportRow) => formatDateOnly(r.dispatchDate),
      },
      {
        key: 'receiptDate',
        label: 'تاريخ الاستلام',
        value: (r: TransferReportRow) => formatDateOnly(r.receiptDate),
      },
    ],
    fetch: (api, p) => api.transfers(p),
  },
  {
    key: 'batch-traceability',
    label: 'تتبّع الدفعة',
    // GetBatchTraceabilityReportHandler's own lookup: a batch number alone is not enough (batch
    // numbers aren't unique across products) — the handler only resolves BatchNumber when
    // ProductId is also given, otherwise it 404s with Batch.NotFound. Both fields required here,
    // not independently — confirmed live, not assumed from the contract's own nullable shape.
    description: 'كل حركة مرّت بها دفعة واحدة، عبر كل المخازن — أدخل الصنف ورقم الدفعة معًا.',
    requires: ['productId', 'batchNumber'],
    filters: [
      { param: 'productId', label: 'الصنف', kind: 'product', required: true },
      { param: 'batchNumber', label: 'رقم الدفعة', kind: 'text', required: true },
    ],
    columns: [
      {
        key: 'date',
        label: 'التاريخ',
        value: (r: BatchTraceRow) => formatInstantCairo(r.transactionDate),
      },
      { key: 'type', label: 'النوع', value: (r: BatchTraceRow) => txTypeLabel(r.transactionType) },
      {
        key: 'warehouse',
        label: 'المخزن',
        value: (r: BatchTraceRow, c: ReportCtx) => warehouseName(c, r.warehouseId),
      },
      {
        key: 'quantity',
        label: 'الكمية',
        value: (r: BatchTraceRow) => number(r.quantity),
        csvValue: (r: BatchTraceRow) => r.quantity,
      },
      {
        key: 'employee',
        label: 'بواسطة',
        value: (r: BatchTraceRow, c: ReportCtx) => employeeName(c, r.employeeId),
      },
    ],
    fetch: (api, p) => api.batchTraceability(p),
    notPaged: true,
  },
  {
    key: 'supplier-catalogue',
    label: 'كتالوج الموردين',
    description: 'ربط كل مورد بأصنافه — الكود الخاص به والأفضلية.',
    requires: [],
    filters: [
      { param: 'supplierId', label: 'المورد', kind: 'supplier' },
      { param: 'supplierType', label: 'نوع المورد', kind: 'supplierType' },
      { param: 'categoryId', label: 'التصنيف', kind: 'category' },
      SUBCATEGORIES_FILTER,
      { param: 'productId', label: 'الصنف', kind: 'product' },
    ],
    columns: [
      {
        key: 'supplier',
        label: 'المورد',
        value: (r: SupplierCatalogueRow, c) => supplierName(c, r.supplierId),
      },
      {
        key: 'product',
        label: 'الصنف',
        value: (r: SupplierCatalogueRow, c) => productName(c, r.productId),
      },
      { key: 'sku', label: 'كود المورد', value: (r: SupplierCatalogueRow) => r.supplierSku ?? '—' },
      {
        key: 'preferred',
        label: 'مفضّل',
        value: (r: SupplierCatalogueRow) => (r.isPreferred ? 'نعم' : '—'),
      },
      {
        key: 'lastValue',
        label: 'آخر قيمة معروفة',
        value: (r: SupplierCatalogueRow) => money(r.lastKnownUnitValue),
        csvValue: (r: SupplierCatalogueRow) => r.lastKnownUnitValue,
      },
    ],
    fetch: (api, p) => api.supplierCatalogue(p),
  },
  // ─── LR (plan §9) ───
  {
    key: 'lendings',
    label: 'سجل الإعارات',
    description: 'كل إعارة: تاريخها ومدتها وموعد إرجاعها وانتهاؤها الفعلي وعدد أجهزتها.',
    requires: [],
    permission: 'Inventory.Lending.View',
    filters: [
      { param: 'from', label: 'من تاريخ', kind: 'date' },
      { param: 'to', label: 'إلى تاريخ', kind: 'date' },
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
      { param: 'productId', label: 'الصنف', kind: 'product' },
      { param: 'supplierId', label: 'المتبرع', kind: 'supplier' },
      { param: 'familyId', label: 'المستفيد', kind: 'beneficiary' },
    ],
    columns: [
      { key: 'number', label: 'رقم الإعارة', value: (r: LendingSummary) => r.number },
      {
        key: 'family',
        label: 'المستفيد',
        value: (r: LendingSummary, c) => beneficiaryName(c, r.familyId),
      },
      {
        key: 'lentOn',
        label: 'تاريخ الإعارة',
        value: (r: LendingSummary) => formatDateOnly(r.lentOn),
      },
      { key: 'period', label: 'المدة', value: (r: LendingSummary) => r.periodTypeAr },
      {
        key: 'expected',
        label: 'الإرجاع المتوقع',
        value: (r: LendingSummary) => formatDateOnly(r.expectedReturnDate),
      },
      {
        key: 'end',
        label: 'الانتهاء الفعلي',
        value: (r: LendingSummary) => formatDateOnly(r.actualEndDate),
      },
      {
        key: 'days',
        label: 'الأيام',
        value: (r: LendingSummary) => (r.daysOut === null ? '—' : number(r.daysOut)),
        csvValue: (r: LendingSummary) => r.daysOut,
      },
      {
        key: 'units',
        label: 'الأجهزة',
        value: (r: LendingSummary) => `${r.openUnitCount} من ${r.unitCount}`,
      },
      {
        key: 'status',
        label: 'الحالة',
        value: (r: LendingSummary) => r.statusAr + (r.isOverdue ? ' · متأخرة' : ''),
      },
    ],
    fetch: (api, p) => api.lendingsReport(p),
  },
  {
    key: 'lending-utilisation',
    label: 'استخدام الأجهزة',
    description:
      'لكل صنف قابل للإعارة: الوحدات، والمعار منها ونسبته، ومرات الإعارة، ومتوسط مدة الإعارة.',
    requires: [],
    permission: 'Inventory.Lending.View',
    notPaged: true,
    filters: [
      { param: 'from', label: 'من تاريخ', kind: 'date' },
      { param: 'to', label: 'إلى تاريخ', kind: 'date' },
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
      { param: 'productId', label: 'الصنف', kind: 'product' },
    ],
    columns: [
      { key: 'product', label: 'الصنف', value: (r: LendingUtilisationRow) => r.productNameAr },
      {
        key: 'units',
        label: 'الوحدات',
        value: (r: LendingUtilisationRow) => number(r.units),
        csvValue: (r: LendingUtilisationRow) => r.units,
      },
      {
        key: 'available',
        label: 'متاحة',
        value: (r: LendingUtilisationRow) => number(r.available),
        csvValue: (r: LendingUtilisationRow) => r.available,
      },
      {
        key: 'onLoan',
        label: 'معارة',
        value: (r: LendingUtilisationRow) => number(r.onLoan),
        csvValue: (r: LendingUtilisationRow) => r.onLoan,
      },
      {
        key: 'pct',
        label: 'نسبة المعار',
        value: (r: LendingUtilisationRow) => `${number(r.onLoanPercent)}٪`,
        csvValue: (r: LendingUtilisationRow) => r.onLoanPercent,
      },
      {
        key: 'maintenance',
        label: 'في الصيانة',
        value: (r: LendingUtilisationRow) => number(r.underMaintenance),
        csvValue: (r: LendingUtilisationRow) => r.underMaintenance,
      },
      {
        key: 'retired',
        label: 'مُكهّنة',
        value: (r: LendingUtilisationRow) => number(r.retired),
        csvValue: (r: LendingUtilisationRow) => r.retired,
      },
      {
        key: 'timesLent',
        label: 'مرات الإعارة',
        value: (r: LendingUtilisationRow) => number(r.timesLent),
        csvValue: (r: LendingUtilisationRow) => r.timesLent,
      },
      {
        key: 'loans',
        label: 'إعارات الفترة',
        value: (r: LendingUtilisationRow) => number(r.loansInRange),
        csvValue: (r: LendingUtilisationRow) => r.loansInRange,
      },
      {
        key: 'avg',
        label: 'متوسط المدة (يوم)',
        value: (r: LendingUtilisationRow) =>
          r.averageLoanDays === null ? '—' : number(r.averageLoanDays),
        csvValue: (r: LendingUtilisationRow) => r.averageLoanDays,
      },
    ],
    fetch: (api, p) => api.lendingUtilisation(p),
  },
  {
    key: 'lending-by-donor',
    label: 'الأجهزة حسب المتبرع',
    description:
      'لكل متبرع: الأجهزة القابلة للإعارة، والمتاح والمعار والمُكهّن، ومرات الإعارة، وعدد المستفيدين الذين خدمتهم.',
    requires: [],
    permission: 'Inventory.Lending.View',
    notPaged: true,
    filters: [
      { param: 'supplierId', label: 'المتبرع', kind: 'supplier' },
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
    ],
    columns: [
      {
        key: 'donor',
        label: 'المتبرع',
        value: (r: LendingByDonorRow) => r.supplierNameAr ?? 'غير منسوب',
      },
      {
        key: 'units',
        label: 'الوحدات',
        value: (r: LendingByDonorRow) => number(r.units),
        csvValue: (r: LendingByDonorRow) => r.units,
      },
      {
        key: 'available',
        label: 'متاحة',
        value: (r: LendingByDonorRow) => number(r.available),
        csvValue: (r: LendingByDonorRow) => r.available,
      },
      {
        key: 'onLoan',
        label: 'معارة',
        value: (r: LendingByDonorRow) => number(r.onLoan),
        csvValue: (r: LendingByDonorRow) => r.onLoan,
      },
      {
        key: 'retired',
        label: 'مُكهّنة',
        value: (r: LendingByDonorRow) => number(r.retired),
        csvValue: (r: LendingByDonorRow) => r.retired,
      },
      {
        key: 'timesLent',
        label: 'مرات الإعارة',
        value: (r: LendingByDonorRow) => number(r.timesLent),
        csvValue: (r: LendingByDonorRow) => r.timesLent,
      },
      {
        key: 'households',
        label: 'مستفيدون خدمتهم',
        value: (r: LendingByDonorRow) => number(r.householdsServed),
        csvValue: (r: LendingByDonorRow) => r.householdsServed,
      },
    ],
    fetch: (api, p) => api.lendingByDonor(p),
  },
  {
    key: 'retirements',
    label: 'التكهين',
    description: 'طلبات التكهين بسببها وطريقة التصرف وقيمتها وحالتها.',
    requires: [],
    permission: 'Inventory.Lending.View',
    filters: [
      { param: 'from', label: 'من تاريخ', kind: 'date' },
      { param: 'to', label: 'إلى تاريخ', kind: 'date' },
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
    ],
    columns: [
      { key: 'number', label: 'رقم الطلب', value: (r: RetirementSummary) => r.number },
      {
        key: 'warehouse',
        label: 'المخزن',
        value: (r: RetirementSummary, c) => warehouseName(c, r.warehouseId),
      },
      { key: 'reason', label: 'السبب', value: (r: RetirementSummary) => r.reasonAr },
      {
        key: 'disposal',
        label: 'التصرف',
        value: (r: RetirementSummary) => r.disposalMethodAr ?? '—',
      },
      {
        key: 'lines',
        label: 'البنود',
        value: (r: RetirementSummary) => number(r.lines),
        csvValue: (r: RetirementSummary) => r.lines,
      },
      {
        key: 'value',
        label: 'القيمة',
        value: (r: RetirementSummary) => money(r.totalValue),
        csvValue: (r: RetirementSummary) => r.totalValue,
      },
      {
        key: 'requested',
        label: 'تاريخ الطلب',
        value: (r: RetirementSummary) => formatInstantCairo(r.requestedAtUtc),
      },
      { key: 'status', label: 'الحالة', value: (r: RetirementSummary) => r.statusAr },
    ],
    fetch: (api, p) => api.retirementsReport(p),
  },
];

export function findInventoryReport(key: string): ReportDef | undefined {
  return INVENTORY_REPORTS.find((r) => r.key === key);
}
