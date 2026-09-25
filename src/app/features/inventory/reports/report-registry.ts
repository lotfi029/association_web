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
  NeedsFulfilmentRow,
  ReportPage,
  StockMovementRow,
  SupplierCatalogueRow,
  SupplierHistoryRow,
  TransferReportRow,
} from '@data/inventory/models/report.model';
import type { ReferenceStore } from '@data/reference/reference-store';
import { adjustmentReasonLabel } from '../adjustments/list/adjustments-list';
import { docStatusPill } from '@ui/status-flow/status-flow';

/** Shared across every report column's own `value()` — the one place that knows how to turn an id
 * into a display name, so no report config repeats `referenceStore.products().get(...)`. */
export interface ReportCtx {
  readonly referenceStore: ReferenceStore;
}

export type ReportFilterKind =
  | 'warehouse'
  | 'supplier'
  | 'category'
  | 'product'
  | 'beneficiary'
  | 'caseType'
  | 'date'
  | 'number'
  | 'checkbox'
  | 'text'
  | 'transactionType'
  | 'supplierType'
  | 'adjustmentReason'
  | 'transferStatus';

export interface ReportFilterDef {
  readonly param: string;
  readonly label: string;
  readonly kind: ReportFilterKind;
  readonly required?: boolean;
}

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
  readonly filters: readonly ReportFilterDef[];
  readonly columns: readonly ReportColumnDef<unknown>[];
  fetch(api: InventoryReportsApiService, params: Record<string, unknown>): Observable<ReportPage<unknown> | BatchTraceReport>;
  readonly notPaged?: boolean;
}

const TRANSACTION_TYPE_LABELS: Record<string, string> = {
  Receipt: 'استلام',
  Distribution: 'توزيع',
  Transfer: 'تحويل',
  Adjustment: 'تسوية',
  Return: 'مرتجع',
  Reversal: 'عكس حركة',
  KitchenIssue: 'صرف للمطبخ',
  KitchenReturn: 'استرجاع من مطبخ',
};

function txTypeLabel(v: string): string {
  return TRANSACTION_TYPE_LABELS[v] ?? v;
}

function productName(ctx: ReportCtx, id: string): string {
  return ctx.referenceStore.products().get(id)?.nameAr ?? id;
}
function warehouseName(ctx: ReportCtx, id: string | null): string {
  return id ? (ctx.referenceStore.warehouses().get(id)?.nameAr ?? id) : '—';
}
function supplierName(ctx: ReportCtx, id: string | null): string {
  return id ? (ctx.referenceStore.suppliers().get(id)?.nameAr ?? id) : '—';
}
function beneficiaryName(ctx: ReportCtx, id: string | null): string {
  return id ? (ctx.referenceStore.beneficiaries().get(id)?.fullNameAr ?? id) : '—';
}
function categoryName(ctx: ReportCtx, id: string | null): string {
  return id ? (ctx.referenceStore.categories().get(id)?.nameAr ?? id) : '—';
}
function employeeName(ctx: ReportCtx, id: string): string {
  return ctx.referenceStore.employeeNames().get(id)?.fullNameAr ?? id;
}

/** FR-RPT-001..013 — read verbatim from `Inventory.Contracts/Reports/ReportContracts.cs` and
 * `Inventory.Infrastructure/Endpoints/ReportEndpoints.cs`. */
export const INVENTORY_REPORTS: readonly ReportDef[] = [
  {
    key: 'current-stock',
    label: 'المخزون الحالي',
    description: 'كل دفعة برصيد موجب حاليًا، حسب المخزن.',
    filters: [
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
      { param: 'supplierId', label: 'المورد', kind: 'supplier' },
      { param: 'categoryId', label: 'الفئة', kind: 'category' },
      { param: 'productId', label: 'الصنف', kind: 'product' },
      { param: 'includeZero', label: 'تضمين الرصيد الصفري', kind: 'checkbox' },
    ],
    columns: [
      { key: 'product', label: 'الصنف', value: (r: CurrentStockRow, c) => productName(c, r.productId) },
      { key: 'warehouse', label: 'المخزن', value: (r: CurrentStockRow, c) => warehouseName(c, r.warehouseId) },
      { key: 'batchNumber', label: 'رقم الدفعة', value: (r: CurrentStockRow) => (r.batchNumber === '(none)' ? 'بدون دفعة' : r.batchNumber) },
      { key: 'expiryDate', label: 'تاريخ الانتهاء', value: (r: CurrentStockRow) => formatDateOnly(r.expiryDate) },
      { key: 'quantity', label: 'الكمية', value: (r: CurrentStockRow) => number(r.quantity), csvValue: (r: CurrentStockRow) => r.quantity },
      { key: 'supplier', label: 'المورد', value: (r: CurrentStockRow, c) => supplierName(c, r.supplierId) },
      { key: 'unitValue', label: 'قيمة الوحدة', value: (r: CurrentStockRow) => money(r.unitValue), csvValue: (r: CurrentStockRow) => r.unitValue },
    ],
    fetch: (api, p) => api.currentStock(p),
  },
  {
    key: 'stock-movement',
    label: 'حركة المخزون',
    description: 'سجل كل حركة رصيد — استلام، صرف، تحويل، تسوية، مرتجع.',
    filters: [
      { param: 'fromDate', label: 'من تاريخ', kind: 'date' },
      { param: 'toDate', label: 'إلى تاريخ', kind: 'date' },
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
      { param: 'supplierId', label: 'المورد', kind: 'supplier' },
      { param: 'productId', label: 'الصنف', kind: 'product' },
      { param: 'transactionType', label: 'نوع الحركة', kind: 'transactionType' },
    ],
    columns: [
      { key: 'date', label: 'التاريخ', value: (r: StockMovementRow) => formatInstantCairo(r.transactionDate) },
      { key: 'product', label: 'الصنف', value: (r: StockMovementRow, c) => productName(c, r.productId) },
      { key: 'warehouse', label: 'المخزن', value: (r: StockMovementRow, c) => warehouseName(c, r.warehouseId) },
      { key: 'type', label: 'النوع', value: (r: StockMovementRow) => txTypeLabel(r.transactionType) },
      { key: 'quantity', label: 'الكمية', value: (r: StockMovementRow) => number(r.quantity), csvValue: (r: StockMovementRow) => r.quantity },
      { key: 'employee', label: 'بواسطة', value: (r: StockMovementRow, c) => employeeName(c, r.employeeId) },
    ],
    fetch: (api, p) => api.stockMovement(p),
  },
  {
    key: 'low-stock',
    label: 'أصناف تحت الحد الأدنى',
    description: 'رصيد كل مخزن أقل من الحد الأدنى المحدد للصنف.',
    filters: [
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
      { param: 'categoryId', label: 'الفئة', kind: 'category' },
    ],
    columns: [
      { key: 'product', label: 'الصنف', value: (r: LowStockRow, c) => productName(c, r.productId) },
      { key: 'warehouse', label: 'المخزن', value: (r: LowStockRow, c) => warehouseName(c, r.warehouseId) },
      { key: 'current', label: 'الرصيد الحالي', value: (r: LowStockRow) => number(r.currentQuantity), csvValue: (r: LowStockRow) => r.currentQuantity },
      { key: 'minimum', label: 'الحد الأدنى', value: (r: LowStockRow) => number(r.minimumQuantity), csvValue: (r: LowStockRow) => r.minimumQuantity },
    ],
    fetch: (api, p) => api.lowStock(p),
  },
  {
    key: 'expiring-stock',
    label: 'دفعات قاربت على الانتهاء',
    description: 'دفعات تنتهي صلاحيتها خلال عدد الأيام القادمة المحدد.',
    filters: [
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
      { param: 'supplierId', label: 'المورد', kind: 'supplier' },
      { param: 'daysAhead', label: 'خلال (أيام)', kind: 'number' },
    ],
    columns: [
      { key: 'product', label: 'الصنف', value: (r: ExpiringStockRow, c) => productName(c, r.productId) },
      { key: 'warehouse', label: 'المخزن', value: (r: ExpiringStockRow, c) => warehouseName(c, r.warehouseId) },
      { key: 'batchNumber', label: 'رقم الدفعة', value: (r: ExpiringStockRow) => (r.batchNumber === '(none)' ? 'بدون دفعة' : r.batchNumber) },
      { key: 'expiryDate', label: 'تاريخ الانتهاء', value: (r: ExpiringStockRow) => formatDateOnly(r.expiryDate) },
      { key: 'quantity', label: 'الكمية', value: (r: ExpiringStockRow) => number(r.quantity), csvValue: (r: ExpiringStockRow) => r.quantity },
    ],
    fetch: (api, p) => api.expiringStock(p),
  },
  {
    key: 'supplier-history',
    label: 'سجل الموردين',
    description: 'كل استلام حسب المورد.',
    filters: [
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
      { param: 'supplierId', label: 'المورد', kind: 'supplier' },
      { param: 'supplierType', label: 'نوع المورد', kind: 'supplierType' },
      { param: 'fromDate', label: 'من تاريخ', kind: 'date' },
      { param: 'toDate', label: 'إلى تاريخ', kind: 'date' },
    ],
    columns: [
      { key: 'receiptNumber', label: 'رقم الاستلام', value: (r: SupplierHistoryRow) => r.receiptNumber },
      { key: 'supplier', label: 'المورد', value: (r: SupplierHistoryRow, c) => supplierName(c, r.supplierId) },
      { key: 'warehouse', label: 'المخزن', value: (r: SupplierHistoryRow, c) => warehouseName(c, r.warehouseId) },
      { key: 'date', label: 'التاريخ', value: (r: SupplierHistoryRow) => formatDateOnly(r.receiptDate) },
      { key: 'product', label: 'الصنف', value: (r: SupplierHistoryRow, c) => productName(c, r.productId) },
      { key: 'quantity', label: 'الكمية', value: (r: SupplierHistoryRow) => number(r.quantity), csvValue: (r: SupplierHistoryRow) => r.quantity },
      { key: 'unitValue', label: 'قيمة الوحدة', value: (r: SupplierHistoryRow) => money(r.unitValue), csvValue: (r: SupplierHistoryRow) => r.unitValue },
    ],
    fetch: (api, p) => api.supplierHistory(p),
  },
  {
    key: 'distributions',
    label: 'التوزيعات',
    description: 'كل صرف لمستفيد، حسب المخزن.',
    filters: [
      { param: 'fromDate', label: 'من تاريخ', kind: 'date' },
      { param: 'toDate', label: 'إلى تاريخ', kind: 'date' },
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
      { param: 'supplierId', label: 'المورد', kind: 'supplier' },
      { param: 'productId', label: 'الصنف', kind: 'product' },
      { param: 'beneficiaryId', label: 'المستفيد', kind: 'beneficiary' },
    ],
    columns: [
      { key: 'number', label: 'الرقم', value: (r: DistributionReportRow) => r.distributionNumber },
      { key: 'warehouse', label: 'المخزن', value: (r: DistributionReportRow, c) => warehouseName(c, r.warehouseId) },
      { key: 'beneficiary', label: 'المستفيد', value: (r: DistributionReportRow, c) => beneficiaryName(c, r.beneficiaryId) },
      { key: 'date', label: 'التاريخ', value: (r: DistributionReportRow) => formatDateOnly(r.distributionDate) },
      { key: 'product', label: 'الصنف', value: (r: DistributionReportRow, c) => productName(c, r.productId) },
      { key: 'quantity', label: 'الكمية', value: (r: DistributionReportRow) => number(r.quantity), csvValue: (r: DistributionReportRow) => r.quantity },
    ],
    fetch: (api, p) => api.distributions(p),
  },
  {
    key: 'needs-fulfilment',
    label: 'تلبية الاحتياجات',
    description: 'استحقاق كل احتياج مقابل ما صُرف فعليًا، والفجوة المتبقية.',
    filters: [
      { param: 'evaluatedAt', label: 'كما في تاريخ', kind: 'date' },
      { param: 'caseTypeId', label: 'نوع الحالة', kind: 'caseType' },
      { param: 'productId', label: 'الصنف', kind: 'product' },
    ],
    columns: [
      { key: 'beneficiary', label: 'المستفيد', value: (r: NeedsFulfilmentRow, c) => beneficiaryName(c, r.beneficiaryId) },
      { key: 'product', label: 'الصنف', value: (r: NeedsFulfilmentRow, c) => productName(c, r.productId) },
      { key: 'periodStart', label: 'بداية الفترة', value: (r: NeedsFulfilmentRow) => formatDateOnly(r.periodStart) },
      { key: 'entitlement', label: 'الاستحقاق', value: (r: NeedsFulfilmentRow) => number(r.entitlement), csvValue: (r: NeedsFulfilmentRow) => r.entitlement },
      { key: 'issued', label: 'المصروف', value: (r: NeedsFulfilmentRow) => number(r.issued), csvValue: (r: NeedsFulfilmentRow) => r.issued },
      { key: 'shortfall', label: 'الفجوة', value: (r: NeedsFulfilmentRow) => number(r.shortfall), csvValue: (r: NeedsFulfilmentRow) => r.shortfall },
    ],
    fetch: (api, p) => api.needsFulfilment(p),
  },
  {
    key: 'beneficiary-assistance',
    label: 'مساعدات مستفيد',
    description: 'كل ما صُرف لمستفيد واحد — المستفيد حقل مطلوب.',
    filters: [
      { param: 'beneficiaryId', label: 'المستفيد', kind: 'beneficiary', required: true },
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
      { param: 'supplierId', label: 'المورد', kind: 'supplier' },
      { param: 'fromDate', label: 'من تاريخ', kind: 'date' },
      { param: 'toDate', label: 'إلى تاريخ', kind: 'date' },
    ],
    columns: [
      { key: 'number', label: 'رقم التوزيع', value: (r: BeneficiaryAssistanceRow) => r.distributionNumber },
      { key: 'date', label: 'التاريخ', value: (r: BeneficiaryAssistanceRow) => formatDateOnly(r.distributionDate) },
      { key: 'warehouse', label: 'المخزن', value: (r: BeneficiaryAssistanceRow, c) => warehouseName(c, r.warehouseId) },
      { key: 'product', label: 'الصنف', value: (r: BeneficiaryAssistanceRow, c) => productName(c, r.productId) },
      { key: 'quantity', label: 'الكمية', value: (r: BeneficiaryAssistanceRow) => number(r.quantity), csvValue: (r: BeneficiaryAssistanceRow) => r.quantity },
    ],
    fetch: (api, p) => api.beneficiaryAssistance(p),
  },
  {
    key: 'aid-value',
    label: 'قيمة المساعدات',
    description: 'إجمالي قيمة ما وُزِّع، مجمّعًا حسب الفئة.',
    filters: [
      { param: 'fromDate', label: 'من تاريخ', kind: 'date' },
      { param: 'toDate', label: 'إلى تاريخ', kind: 'date' },
      { param: 'categoryId', label: 'الفئة', kind: 'category' },
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
      { param: 'supplierId', label: 'المورد', kind: 'supplier' },
    ],
    columns: [
      { key: 'category', label: 'الفئة', value: (r: AidValueRow, c) => categoryName(c, r.categoryId) },
      { key: 'valuedQty', label: 'كمية مُقيَّمة', value: (r: AidValueRow) => number(r.valuedQuantity), csvValue: (r: AidValueRow) => r.valuedQuantity },
      { key: 'totalValue', label: 'إجمالي القيمة', value: (r: AidValueRow) => money(r.totalValue), csvValue: (r: AidValueRow) => r.totalValue },
      { key: 'unvaluedQty', label: 'كمية غير مُقيَّمة', value: (r: AidValueRow) => number(r.unvaluedQuantity), csvValue: (r: AidValueRow) => r.unvaluedQuantity },
    ],
    fetch: (api, p) => api.aidValue(p),
  },
  {
    key: 'adjustments',
    label: 'التسويات',
    description: 'كل تسوية جرد — الفرق الإجمالي وعدد البنود.',
    filters: [
      { param: 'fromDate', label: 'من تاريخ', kind: 'date' },
      { param: 'toDate', label: 'إلى تاريخ', kind: 'date' },
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
      { param: 'supplierId', label: 'المورد', kind: 'supplier' },
      { param: 'reason', label: 'السبب', kind: 'adjustmentReason' },
    ],
    columns: [
      { key: 'number', label: 'الرقم', value: (r: AdjustmentReportRow) => r.adjustmentNumber },
      { key: 'warehouse', label: 'المخزن', value: (r: AdjustmentReportRow, c) => warehouseName(c, r.warehouseId) },
      { key: 'date', label: 'التاريخ', value: (r: AdjustmentReportRow) => formatDateOnly(r.adjustmentDate) },
      { key: 'reason', label: 'السبب', value: (r: AdjustmentReportRow) => adjustmentReasonLabel(r.reason) },
      { key: 'status', label: 'الحالة', value: (r: AdjustmentReportRow) => docStatusPill(r.status).label },
      { key: 'difference', label: 'إجمالي الفرق', value: (r: AdjustmentReportRow) => number(r.totalDifference), csvValue: (r: AdjustmentReportRow) => r.totalDifference },
      { key: 'lineCount', label: 'عدد البنود', value: (r: AdjustmentReportRow) => String(r.lineCount) },
    ],
    fetch: (api, p) => api.adjustments(p),
  },
  {
    key: 'transfers',
    label: 'التحويلات',
    description: 'كل تحويل بين مخزنين.',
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
      { key: 'source', label: 'من مخزن', value: (r: TransferReportRow, c) => warehouseName(c, r.sourceWarehouseId) },
      { key: 'destination', label: 'إلى مخزن', value: (r: TransferReportRow, c) => warehouseName(c, r.destinationWarehouseId) },
      { key: 'status', label: 'الحالة', value: (r: TransferReportRow) => docStatusPill(r.status).label },
      { key: 'dispatchDate', label: 'تاريخ الإرسال', value: (r: TransferReportRow) => formatDateOnly(r.dispatchDate) },
      { key: 'receiptDate', label: 'تاريخ الاستلام', value: (r: TransferReportRow) => formatDateOnly(r.receiptDate) },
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
    filters: [
      { param: 'productId', label: 'الصنف', kind: 'product', required: true },
      { param: 'batchNumber', label: 'رقم الدفعة', kind: 'text', required: true },
    ],
    columns: [
      { key: 'date', label: 'التاريخ', value: (r: BatchTraceRow) => formatInstantCairo(r.transactionDate) },
      { key: 'type', label: 'النوع', value: (r: BatchTraceRow) => txTypeLabel(r.transactionType) },
      { key: 'warehouse', label: 'المخزن', value: (r: BatchTraceRow, c: ReportCtx) => warehouseName(c, r.warehouseId) },
      { key: 'quantity', label: 'الكمية', value: (r: BatchTraceRow) => number(r.quantity), csvValue: (r: BatchTraceRow) => r.quantity },
      { key: 'employee', label: 'بواسطة', value: (r: BatchTraceRow, c: ReportCtx) => employeeName(c, r.employeeId) },
    ],
    fetch: (api, p) => api.batchTraceability(p),
    notPaged: true,
  },
  {
    key: 'supplier-catalogue',
    label: 'كتالوج الموردين',
    description: 'ربط كل مورد بأصنافه — الكود الخاص به والأفضلية.',
    filters: [
      { param: 'supplierId', label: 'المورد', kind: 'supplier' },
      { param: 'supplierType', label: 'نوع المورد', kind: 'supplierType' },
      { param: 'categoryId', label: 'الفئة', kind: 'category' },
      { param: 'productId', label: 'الصنف', kind: 'product' },
    ],
    columns: [
      { key: 'supplier', label: 'المورد', value: (r: SupplierCatalogueRow, c) => supplierName(c, r.supplierId) },
      { key: 'product', label: 'الصنف', value: (r: SupplierCatalogueRow, c) => productName(c, r.productId) },
      { key: 'sku', label: 'كود المورد', value: (r: SupplierCatalogueRow) => r.supplierSku ?? '—' },
      { key: 'preferred', label: 'مفضّل', value: (r: SupplierCatalogueRow) => (r.isPreferred ? 'نعم' : '—') },
      { key: 'lastValue', label: 'آخر قيمة معروفة', value: (r: SupplierCatalogueRow) => money(r.lastKnownUnitValue), csvValue: (r: SupplierCatalogueRow) => r.lastKnownUnitValue },
    ],
    fetch: (api, p) => api.supplierCatalogue(p),
  },
];

export function findInventoryReport(key: string): ReportDef | undefined {
  return INVENTORY_REPORTS.find((r) => r.key === key);
}
