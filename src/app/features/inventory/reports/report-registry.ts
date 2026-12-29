import { Observable } from 'rxjs';
import { formatDateOnly, formatInstantCairo } from '@core/date/date';
import { money, number } from '@core/format/format';
import type { RecordRef } from '@core/nav/record-window';
import type { InventoryReportsApiService } from '@data/inventory/reports-api.service';
import type { ReportPage } from '@data/inventory/models/report.model';
import type {
  IssuesByFamilyRow,
  LowStockRow,
  ReceiptsBySupplierRow,
  StockBalanceRow,
  StockLedgerRow,
} from '@data/inventory/models/stock-report.model';
import type {
  LendingByDonorRow,
  LendingSummary,
  LendingUtilisationRow,
  RetirementSummary,
} from '@data/inventory/models/lending.model';
import type { ReferenceStore } from '@data/reference/reference-store';
import type { ReportColumn, ServerSort } from '@ui/report-shell/report-column';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { enumLabel } from '@util/enum-labels';
import { DOC_TABS, isDocType } from '../documents/shared/document-rules';
import { lendingStatusVariant } from '../lending/lending-shared';

/** Shared across every report column's own `value()` — the one place that knows how to turn an id
 * into a display name, so no report config repeats `referenceStore.items().get(...)`. */
export interface ReportCtx {
  readonly referenceStore: ReferenceStore;
  /** The applied filters (the balance's rows are items, groups or warehouses by its grouping). */
  readonly applied: Readonly<Record<string, string>>;
}

export type ReportFilterKind =
  | 'warehouse'
  | 'supplier'
  | 'category'
  | 'product'
  | 'template'
  | 'beneficiary'
  | 'date'
  | 'number'
  | 'checkbox'
  | 'text'
  | 'voucherType'
  | 'groupBy'
  | 'receiptKind';

export interface ReportFilterDef {
  readonly param: string;
  readonly label: string;
  readonly kind: ReportFilterKind;
  readonly required?: boolean;
  /** CAT: a checkbox that is on while the URL names nothing; turning it off sends `false` explicitly. */
  readonly defaultOn?: boolean;
}

export interface ReportColumnDef<TRow> extends ReportColumn<TRow, ReportCtx, RecordRef> {
  /** M9 F11: CSV export's own value when it differs from the on-screen `value()` (the raw number). */
  csvValue?(row: TRow, ctx: ReportCtx): string | number | null;
  /** A price or a value (association_docs#249): the API sends it only to who holds `Inventory.Reports.View`, so for anyone else the
   * whole column is left out, on screen, on paper and in a file the browser builds. */
  readonly priced?: boolean;
  /** The code's heading in a file the browser builds, where it keeps a column of its own before this one. */
  readonly codeLabel?: string;
}

/** A metric tile from the API's own totals (never a sum of the rows on screen). */
export interface ReportMetricDef {
  readonly label: string;
  readonly value: string;
  /** As a column's: left out for who the API sends no values to. */
  readonly priced?: boolean;
}

/** The catalog's headings for these reports, in order. */
export const INVENTORY_REPORT_GROUPS = ['الأرصدة والحركة', 'الوارد والمصروف', 'الإعارة والأجهزة'] as const;
export type InventoryReportGroup = (typeof INVENTORY_REPORT_GROUPS)[number];

/** `TRow` is erased to `unknown` at the array level — a rendering table, not a typed API surface. */
export interface ReportDef {
  readonly key: string;
  readonly label: string;
  readonly description: string;
  /** The heading the catalog lists the report under. */
  readonly group: InventoryReportGroup;
  /** UIA-R [W5]: the params the report does not run without — equals the filters marked `required`. */
  readonly requires: readonly string[];
  /** UIA-R: «طباعة» is offered (default true). */
  readonly printable?: boolean;
  readonly filters: readonly ReportFilterDef[];
  readonly columns: readonly ReportColumnDef<unknown>[];
  /** What the endpoint takes in `sort` (a paged report); its files and the paper follow the same sort. */
  readonly serverSort?: ServerSort;
  fetch(
    api: InventoryReportsApiService,
    params: Record<string, unknown>,
  ): Observable<ReportPage<unknown>>;
  /** Tiles from the API's own totals (`ReportPage.meta`). */
  metrics?(meta: Readonly<Record<string, number | null>>): readonly ReportMetricDef[];
  readonly notPaged?: boolean;
  /** The most rows the endpoint gives in one page when it is not the usual 500; it refuses more. */
  readonly maxPageSize?: number;
  /** LR: the report's own read permission when it is not `Inventory.Reports.View`. */
  readonly permission?: string;
  /** INV3-W5 (AF-7): other permissions that also run it - the balance and low stock with `Stock.View`, the ledger with
   * `Transactions.View`. */
  readonly alsoAllowed?: readonly string[];
  /** INV3: the V3 report's server CSV (`?format=csv`, `Inventory.Reports.Export`) - the export downloads it as is. */
  readonly serverCsv?: string;
  /** «أمر شراء»: the rows are items short in a warehouse (`LowStockRow`), and a purchase order starts from them. */
  readonly purchaseOrder?: boolean;
}

/** An item under its minimum, as the balance and the low-stock report both say it. */
const BELOW_MINIMUM = 'تحت الحد';

function warehouseName(ctx: ReportCtx, id: string | null): string {
  return id ? (ctx.referenceStore.warehouses().get(id)?.nameAr ?? '—') : '—';
}
function supplierName(ctx: ReportCtx, id: string | null): string {
  return id ? (ctx.referenceStore.suppliers().get(id)?.nameAr ?? '—') : '—';
}
function beneficiaryName(ctx: ReportCtx, id: string | null): string {
  return id ? (ctx.referenceStore.beneficiaries().get(id)?.fullNameAr ?? '—') : '—';
}
const supplier = (id: string | null): RecordRef | null => (id ? { kind: 'supplier', id } : null);
/** A ledger line's document, when it is one of the five stock documents. */
const voucher = (r: StockLedgerRow): RecordRef | null =>
  isDocType(r.voucherType) ? { kind: 'document', id: r.voucherId, tab: DOC_TABS[r.voucherType] } : null;
const qty = (v: number | null | undefined) => (v === null || v === undefined ? '—' : number(v));

/** INV3-W5: the five V3 stock reports (`/api/inventory/reports/*`, API `StockReportContracts.cs`), then the lending
 * reports (LR, unchanged). Quantities are in each item's stock unit. */
export const INVENTORY_REPORTS: readonly ReportDef[] = [
  {
    key: 'stock-balance',
    label: 'أرصدة المخزون',
    description:
      'الرصيد والقيمة لكل صنف أو قالب أو قسم أو مخزن، في تاريخ معيّن، مع الأصناف تحت الحد الأدنى.',
    group: 'الأرصدة والحركة',
    requires: [],
    alsoAllowed: ['Inventory.Stock.View'],
    serverCsv: 'stock-balance',
    filters: [
      { param: 'groupBy', label: 'التجميع حسب', kind: 'groupBy' },
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
      { param: 'groupId', label: 'القسم', kind: 'category' },
      { param: 'belowMinimum', label: 'تحت الحد الأدنى فقط', kind: 'checkbox' },
      { param: 'asOf', label: 'في تاريخ', kind: 'date' },
    ],
    serverSort: 'columns',
    columns: [
      {
        key: 'name',
        label: 'الاسم',
        value: (r: StockBalanceRow) => r.nameAr,
        code: (r: StockBalanceRow) => r.code,
        record: (r: StockBalanceRow, c) => (c.applied['groupBy'] === 'warehouse' ? { kind: 'warehouse', id: r.id } : null),
      },
      {
        key: 'qty',
        label: 'الرصيد',
        value: (r: StockBalanceRow) => number(r.qty),
        csvValue: (r: StockBalanceRow) => r.qty,
      },
      // INV3-UA (U11): a template row is one per unit; a warehouse/group total that mixes items has none («—»).
      { key: 'unit', label: 'الوحدة', value: (r: StockBalanceRow) => r.stockUomNameAr ?? '—' },
      {
        key: 'rate',
        label: 'متوسط التكلفة',
        priced: true,
        value: (r: StockBalanceRow) => money(r.rate),
        csvValue: (r: StockBalanceRow) => r.rate,
      },
      {
        key: 'value',
        label: 'القيمة',
        priced: true,
        value: (r: StockBalanceRow) => money(r.value),
        csvValue: (r: StockBalanceRow) => r.value,
      },
      {
        key: 'min',
        label: 'الحد الأدنى',
        value: (r: StockBalanceRow) => qty(r.minQty),
        csvValue: (r: StockBalanceRow) => r.minQty,
      },
      {
        key: 'below',
        label: 'تحت الحد',
        value: (r: StockBalanceRow) => (r.belowMinimum ? BELOW_MINIMUM : '—'),
        tone: (r: StockBalanceRow) => (r.belowMinimum ? 'warning' : null),
      },
    ],
    fetch: (api, p) => api.stockBalance(p),
    metrics: (m) => [{ label: 'إجمالي القيمة', value: money(m['totalValue']), priced: true }],
  },
  {
    key: 'stock-ledger',
    label: 'دفتر حركة المخزون',
    description: 'كل حركة على الأصناف: المستند ونوعه، والكمية والتكلفة، والرصيد والقيمة بعدها.',
    group: 'الأرصدة والحركة',
    requires: [],
    alsoAllowed: ['Inventory.Transactions.View'],
    serverCsv: 'stock-ledger',
    filters: [
      { param: 'itemId', label: 'الصنف', kind: 'product' },
      { param: 'templateId', label: 'القالب (كل متغيراته)', kind: 'template' },
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
      { param: 'voucherType', label: 'نوع الحركة', kind: 'voucherType' },
      { param: 'from', label: 'من تاريخ', kind: 'date' },
      { param: 'to', label: 'إلى تاريخ', kind: 'date' },
    ],
    serverSort: ['date'],
    columns: [
      {
        key: 'voucher',
        label: 'الحركة',
        value: (r: StockLedgerRow) => `${r.isReversal ? 'إلغاء ' : ''}${r.voucherTypeAr}`,
        code: (r: StockLedgerRow) => r.voucherNo,
        record: voucher,
      },
      {
        key: 'date',
        label: 'التاريخ',
        value: (r: StockLedgerRow) => formatDateOnly(r.postingDate),
      },
      { key: 'item', label: 'الصنف', value: (r: StockLedgerRow) => r.itemNameAr, code: (r: StockLedgerRow) => r.itemCode },
      { key: 'warehouse', label: 'المخزن', value: (r: StockLedgerRow) => r.warehouseNameAr },
      {
        key: 'qty',
        label: 'الكمية',
        value: (r: StockLedgerRow) => number(r.qty),
        csvValue: (r: StockLedgerRow) => r.qty,
      },
      {
        key: 'rate',
        label: 'التكلفة',
        priced: true,
        value: (r: StockLedgerRow) => money(r.qty > 0 ? r.incomingRate : r.valuationRate),
        csvValue: (r: StockLedgerRow) => (r.qty > 0 ? r.incomingRate : r.valuationRate),
      },
      {
        key: 'diff',
        label: 'تغير القيمة',
        priced: true,
        value: (r: StockLedgerRow) => money(r.valueDifference),
        csvValue: (r: StockLedgerRow) => r.valueDifference,
      },
      {
        key: 'qtyAfter',
        label: 'الرصيد بعدها',
        value: (r: StockLedgerRow) => number(r.qtyAfter),
        csvValue: (r: StockLedgerRow) => r.qtyAfter,
      },
      {
        key: 'valueAfter',
        label: 'القيمة بعدها',
        priced: true,
        value: (r: StockLedgerRow) => money(r.valueAfter),
        csvValue: (r: StockLedgerRow) => r.valueAfter,
      },
    ],
    fetch: (api, p) => api.stockLedger(p),
    metrics: (m) =>
      m['openingQty'] === null || m['openingQty'] === undefined
        ? []
        : [
            { label: 'الرصيد الافتتاحي', value: number(m['openingQty']) },
            { label: 'القيمة الافتتاحية', value: money(m['openingValue']), priced: true },
          ],
  },
  {
    key: 'low-stock',
    label: 'أصناف تحت الحد الأدنى',
    description: 'الأصناف التي نزل رصيدها في مخزن عن حد الطلب، والعجز.',
    group: 'الأرصدة والحركة',
    requires: [],
    alsoAllowed: ['Inventory.Stock.View'],
    serverCsv: 'low-stock',
    purchaseOrder: true,
    filters: [{ param: 'warehouseId', label: 'المخزن', kind: 'warehouse' }],
    serverSort: 'columns',
    columns: [
      { key: 'item', label: 'الصنف', value: (r: LowStockRow) => r.itemNameAr, code: (r: LowStockRow) => r.itemCode },
      { key: 'warehouse', label: 'المخزن', value: (r: LowStockRow) => r.warehouseNameAr },
      {
        key: 'qty',
        label: 'الرصيد',
        value: (r: LowStockRow) => number(r.qty),
        csvValue: (r: LowStockRow) => r.qty,
      },
      {
        key: 'min',
        label: 'الحد الأدنى',
        value: (r: LowStockRow) => number(r.minQty),
        csvValue: (r: LowStockRow) => r.minQty,
      },
      {
        key: 'shortfall',
        label: 'العجز',
        value: (r: LowStockRow) => number(r.shortfall),
        csvValue: (r: LowStockRow) => r.shortfall,
      },
      {
        key: 'state',
        label: 'الحالة',
        value: (r: LowStockRow) => (r.qty <= 0 ? 'نفد' : BELOW_MINIMUM),
        tone: (r: LowStockRow) => (r.qty <= 0 ? 'danger' : 'warning'),
      },
    ],
    fetch: (api, p) => api.lowStock(p),
  },
  {
    key: 'issues-by-family',
    label: 'المصروف للأسر',
    description: 'لكل أسرة: عدد مستندات الصرف والكمية والقيمة (صافي المرتجعات).',
    group: 'الوارد والمصروف',
    requires: [],
    serverCsv: 'issues-by-family',
    filters: [
      { param: 'familyId', label: 'الأسرة', kind: 'beneficiary' },
      { param: 'from', label: 'من تاريخ', kind: 'date' },
      { param: 'to', label: 'إلى تاريخ', kind: 'date' },
    ],
    serverSort: 'columns',
    columns: [
      {
        key: 'family',
        label: 'الأسرة',
        value: (r: IssuesByFamilyRow, c) => r.familyNameAr ?? beneficiaryName(c, r.familyId),
        code: (r: IssuesByFamilyRow) => r.familyNumber,
      },
      {
        key: 'documents',
        label: 'المستندات',
        value: (r: IssuesByFamilyRow) => number(r.documents),
        csvValue: (r: IssuesByFamilyRow) => r.documents,
      },
      {
        key: 'qty',
        label: 'الكمية',
        value: (r: IssuesByFamilyRow) => number(r.qty),
        csvValue: (r: IssuesByFamilyRow) => r.qty,
      },
      {
        key: 'value',
        label: 'القيمة',
        value: (r: IssuesByFamilyRow) => money(r.value),
        csvValue: (r: IssuesByFamilyRow) => r.value,
      },
    ],
    fetch: (api, p) => api.issuesByFamily(p),
  },
  {
    key: 'receipts-by-supplier',
    label: 'الوارد من الموردين والمتبرعين',
    description: 'لكل مورد أو متبرع: عدد إيصالات الاستلام ونوعها والكمية والقيمة (صافي المرتجعات).',
    group: 'الوارد والمصروف',
    requires: [],
    serverCsv: 'receipts-by-supplier',
    filters: [
      { param: 'supplierId', label: 'المورد أو المتبرع', kind: 'supplier' },
      { param: 'kind', label: 'نوع الاستلام', kind: 'receiptKind' },
      { param: 'from', label: 'من تاريخ', kind: 'date' },
      { param: 'to', label: 'إلى تاريخ', kind: 'date' },
    ],
    serverSort: 'columns',
    columns: [
      {
        key: 'supplier',
        label: 'المورد أو المتبرع',
        value: (r: ReceiptsBySupplierRow, c) => r.supplierNameAr ?? supplierName(c, r.supplierId),
        record: (r: ReceiptsBySupplierRow) => supplier(r.supplierId),
      },
      {
        key: 'kind',
        label: 'النوع',
        value: (r: ReceiptsBySupplierRow) => r.kindAr || enumLabel('receiptKind', r.kind),
      },
      {
        key: 'documents',
        label: 'الإيصالات',
        value: (r: ReceiptsBySupplierRow) => number(r.documents),
        csvValue: (r: ReceiptsBySupplierRow) => r.documents,
      },
      {
        key: 'qty',
        label: 'الكمية',
        value: (r: ReceiptsBySupplierRow) => number(r.qty),
        csvValue: (r: ReceiptsBySupplierRow) => r.qty,
      },
      {
        key: 'value',
        label: 'القيمة',
        value: (r: ReceiptsBySupplierRow) => money(r.value),
        csvValue: (r: ReceiptsBySupplierRow) => r.value,
      },
    ],
    fetch: (api, p) => api.receiptsBySupplier(p),
  },
  // ─── LR (plan §9) ───
  {
    key: 'lendings',
    label: 'سجل الإعارات',
    description: 'كل إعارة: تاريخها ومدتها وموعد إرجاعها وانتهاؤها الفعلي وعدد أجهزتها.',
    group: 'الإعارة والأجهزة',
    maxPageSize: 200,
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
    serverSort: 'columns',
    columns: [
      {
        key: 'family',
        label: 'المستفيد',
        value: (r: LendingSummary, c) => beneficiaryName(c, r.familyId),
        code: (r: LendingSummary) => r.number,
        codeLabel: 'رقم الإعارة',
        needs: 'Inventory.Beneficiaries.View',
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
        tone: (r: LendingSummary) => (r.isOverdue ? 'danger' : lendingStatusVariant(r.status)),
      },
    ],
    fetch: (api, p) => api.lendingsReport(p),
  },
  {
    key: 'lending-utilisation',
    label: 'استخدام الأجهزة',
    description:
      'لكل صنف قابل للإعارة: الأجهزة، والمعار منها ونسبته، ومرات الإعارة، ومتوسط مدة الإعارة.',
    group: 'الإعارة والأجهزة',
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
        label: 'الأجهزة',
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
    group: 'الإعارة والأجهزة',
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
        record: (r: LendingByDonorRow) => supplier(r.supplierId),
      },
      {
        key: 'units',
        label: 'الأجهزة',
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
    group: 'الإعارة والأجهزة',
    maxPageSize: 200,
    requires: [],
    permission: 'Inventory.Lending.View',
    filters: [
      { param: 'from', label: 'من تاريخ', kind: 'date' },
      { param: 'to', label: 'إلى تاريخ', kind: 'date' },
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
    ],
    serverSort: 'columns',
    columns: [
      {
        key: 'warehouse',
        label: 'المخزن',
        value: (r: RetirementSummary, c) => warehouseName(c, r.warehouseId),
        code: (r: RetirementSummary) => r.number,
        codeLabel: 'رقم الطلب',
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
        priced: true,
        value: (r: RetirementSummary) => money(r.totalValue),
        csvValue: (r: RetirementSummary) => r.totalValue,
      },
      {
        key: 'requested',
        label: 'تاريخ الطلب',
        value: (r: RetirementSummary) => formatInstantCairo(r.requestedAtUtc),
      },
      { key: 'status', label: 'الحالة', value: (r: RetirementSummary) => r.statusAr, tone: (r: RetirementSummary) => docStatusPill(r.status).variant },
    ],
    fetch: (api, p) => api.retirementsReport(p),
  },
];

/** Who may run a report, any one of these: the same list hides its card in «التقارير» and stops its call. */
export function inventoryReportReaders(def: ReportDef): readonly string[] {
  return def.permission ? [def.permission] : ['Inventory.Reports.View', ...(def.alsoAllowed ?? [])];
}

export function findInventoryReport(key: string): ReportDef | undefined {
  return INVENTORY_REPORTS.find((r) => r.key === key);
}
