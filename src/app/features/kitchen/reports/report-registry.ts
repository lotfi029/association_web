import { formatDateOnly, formatInstantCairo } from '@core/date/date';
import { money, number } from '@core/format/format';
import type { RecordRef } from '@core/nav/record-window';
import type { ReferenceStore } from '@data/reference/reference-store';
import type {
  CostPerServingRow,
  DistributionModeRow,
  DistributionMealRow,
  DistributionReport,
  DistributionSponsorRow,
  ExpiryBatchRow,
  ExpiryLossRow,
  ExpiryReport,
  ExtraReportRow,
  MaterialsReconciliationRow,
  MealWasteReportRow,
  ProductionCostRow,
  ProductionTimeRow,
  ReturnReportRow,
  StoreStockReportRow,
  TransferReportRow,
  WriteOffReportRow,
} from '@data/kitchen/models/kv2.model';
import type { FieldOption } from '@ui/field/field';
import type { ReportColumn, ServerSort } from '@ui/report-shell/report-column';
import type { ReportMetricVm } from '@ui/report-shell/report-view-model';
import { type EnumKind, enumLabel } from '@util/enum-labels';
import { type SortValue, timeOf } from '@util/sort-rows';
import { kitchenPill } from '../shared/kitchen-pill';
import { OVERVIEW_REPORT } from './overview-report';

export interface KitchenReportCtx {
  readonly referenceStore: ReferenceStore;
}

/** The filters every KV2 row report takes (`ReportEndpoints.cs`); `withinHours` is the expiry report's own. A `choice` lists
 * its own `options`. */
export type KitchenReportFilterKind = 'fund' | 'warehouse' | 'meal' | 'date' | 'number' | 'choice';

export interface KitchenReportFilterDef {
  readonly param: string;
  readonly label: string;
  readonly kind: KitchenReportFilterKind;
  readonly required?: boolean;
  readonly options?: readonly FieldOption[];
  /** The value while the address names none. */
  default?(): string;
}

export interface KitchenReportColumnDef<TRow> extends ReportColumn<TRow, KitchenReportCtx, RecordRef> {
  /** What the column sorts by when it is not its text: a figure or a time (in a report that is not paged; the server sorts
   * the others). */
  sort?(row: TRow): SortValue;
}

/** One table of an object report (`distribution`, `expiry`, a section of `overview`): its rows read from the response. */
export interface KitchenReportTableDef {
  readonly title: string;
  rows(data: unknown): readonly unknown[];
  readonly columns: readonly KitchenReportColumnDef<unknown>[];
  footer?(data: unknown): Readonly<Record<string, string>>;
  readonly empty?: string;
  /** False leaves the table out: it is about money the reader does not get. */
  when?(data: unknown): boolean;
  /** Another kitchen report (its key) that says more; shown to who may run it. */
  readonly link?: { readonly report: string; readonly label: string };
}

/** One part of a report made of several (`overview`): its figures and its tables, from the one response. */
export interface KitchenReportSectionDef {
  readonly key: string;
  readonly title: string;
  metrics?(data: unknown): readonly ReportMetricVm[];
  notes?(data: unknown): readonly string[];
  readonly tables: readonly KitchenReportTableDef[];
}

/** The catalog's headings for these reports, in order. */
export const KITCHEN_REPORT_GROUPS = ['الملخص', 'الإنتاج', 'الوجبات', 'المواد والمخزن'] as const;
export type KitchenReportGroup = (typeof KITCHEN_REPORT_GROUPS)[number];

/**
 * KW7 (BRD §15, RP-2…RP-14): one Kitchen V2 report under `/api/kitchen/reports/<route>`. A row report (`columns`) pages
 * with `page` + `pageSize` (0-based, X-Total-Count); an object report (`tables`) answers several tables at once and is not
 * paged; `sections` is an object report in parts. FIX-K4: every row report downloads the server's CSV (`?format=csv`, `Kitchen.Reports.Export`). Money is null
 * without `Kitchen.Costing.View` — `money()` shows «—».
 */
export interface KitchenReportDef {
  readonly key: string;
  readonly label: string;
  readonly description: string;
  /** The heading the catalog lists the report under. */
  readonly group: KitchenReportGroup;
  /** UIA-R [W5]: the params the report does not run without (equals the filters marked `required`). */
  readonly requires: readonly string[];
  /** Any one of them runs the report. */
  readonly permission: string | readonly string[];
  readonly route: string;
  readonly filters: readonly KitchenReportFilterDef[];
  readonly columns?: readonly KitchenReportColumnDef<unknown>[];
  /** What the endpoint of a row report takes in `sort`; its files and the paper follow the same sort. */
  readonly serverSort?: ServerSort;
  readonly tables?: readonly KitchenReportTableDef[];
  readonly sections?: readonly KitchenReportSectionDef[];
  /** The days the figures cover, when the API may shorten what was asked (a day that has not come). */
  period?(data: unknown): { readonly from: string; readonly to: string };
  /** Why the applied filters can't be asked for, or null. */
  problem?(applied: Readonly<Record<string, string>>): string | null;
  metrics?(data: unknown): readonly { readonly label: string; readonly value: string }[];
}

const REPORTS_VIEW = 'Kitchen.Reports.View';
/** Without it the API gives no money at all, not even its order. */
const COSTING_VIEW = 'Kitchen.Costing.View';

const COMMON_FILTERS: readonly KitchenReportFilterDef[] = [
  { param: 'fundId', label: 'الصندوق', kind: 'fund' },
  { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
  { param: 'mealId', label: 'الوجبة', kind: 'meal' },
  { param: 'from', label: 'من تاريخ', kind: 'date' },
  { param: 'to', label: 'إلى تاريخ', kind: 'date' },
];

const meal = (name: string | null) => name ?? '—';
const optional = (v: number | null) => (v === null ? '—' : number(v));
const line = (r: { readonly lineId: string }): RecordRef => ({ kind: 'kitchenLine', id: r.lineId });
/** A status column: the kitchen's words in its pill. */
const status = (kind: EnumKind): KitchenReportColumnDef<{ readonly status: string }> => ({
  key: 'status',
  label: 'الحالة',
  value: (r) => kitchenPill(kind, r.status).label,
  tone: (r) => kitchenPill(kind, r.status).variant,
});
const text = (v: string | null) => (v && v.trim() ? v : '—');

const KV2_REPORTS: readonly KitchenReportDef[] = [
  {
    key: 'production-cost',
    label: 'تكلفة الإنتاج',
    description: 'لكل بند: التكلفة التقديرية والفعلية، وتكلفة الحصة، والهدر والمواد الإضافية، والفرق عن التقدير.',
    group: 'الإنتاج',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'production-cost',
    filters: COMMON_FILTERS,
    serverSort: 'columns',
    columns: [
      { key: 'meal', label: 'الوجبة', value: (r: ProductionCostRow) => meal(r.mealNameAr), code: (r: ProductionCostRow) => r.number, record: line },
      status('kitchenLineStatus'),
      { key: 'date', label: 'التاريخ المخطط', value: (r: ProductionCostRow) => formatDateOnly(r.plannedDate) },
      { key: 'servings', label: 'الحصص (منتج / مخطط)', value: (r: ProductionCostRow) => `${number(r.producedServings)} / ${number(r.plannedServings)}` },
      { key: 'est', label: 'التكلفة التقديرية', value: (r: ProductionCostRow) => money(r.estCost), needs: COSTING_VIEW },
      { key: 'actual', label: 'التكلفة الفعلية', value: (r: ProductionCostRow) => money(r.actualCost), needs: COSTING_VIEW },
      { key: 'per', label: 'تكلفة الحصة', value: (r: ProductionCostRow) => money(r.actualPerServing), needs: COSTING_VIEW },
      { key: 'estPer', label: 'تقدير الحصة', value: (r: ProductionCostRow) => money(r.estPerServing), needs: COSTING_VIEW },
      { key: 'waste', label: 'الهدر', value: (r: ProductionCostRow) => money(r.wasteCost), needs: COSTING_VIEW },
      { key: 'extras', label: 'مواد إضافية', value: (r: ProductionCostRow) => money(r.extrasCost), needs: COSTING_VIEW },
      { key: 'overhead', label: 'إضافية على المصاريف', value: (r: ProductionCostRow) => money(r.overheadExtras), needs: COSTING_VIEW },
      { key: 'variance', label: 'فرق الحصة', value: (r: ProductionCostRow) => money(r.variance), needs: COSTING_VIEW },
    ],
  },
  {
    key: 'materials',
    label: 'تسوية المواد',
    description: 'لكل بند وصنف: المخطط والمستلم والمأخوذ من المشترك والمرتجع والمستهلك والهدر والمحرر والمحتجز.',
    group: 'الإنتاج',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'materials',
    filters: COMMON_FILTERS,
    serverSort: 'columns',
    columns: [
      { key: 'meal', label: 'الوجبة', value: (r: MaterialsReconciliationRow) => meal(r.mealNameAr), code: (r: MaterialsReconciliationRow) => r.lineNumber, record: line },
      { key: 'item', label: 'الصنف', value: (r: MaterialsReconciliationRow) => r.itemNameAr ?? '—' },
      { key: 'planned', label: 'المخطط', value: (r: MaterialsReconciliationRow) => number(r.planned) },
      { key: 'received', label: 'المستلم', value: (r: MaterialsReconciliationRow) => number(r.received) },
      { key: 'shared', label: 'من المشترك', value: (r: MaterialsReconciliationRow) => number(r.fromShared) },
      { key: 'returned', label: 'المرتجع', value: (r: MaterialsReconciliationRow) => number(r.returned) },
      { key: 'net', label: 'صافي المصروف', value: (r: MaterialsReconciliationRow) => number(r.netIssued) },
      { key: 'consumed', label: 'المستهلك', value: (r: MaterialsReconciliationRow) => number(r.consumed) },
      { key: 'wasted', label: 'الهدر', value: (r: MaterialsReconciliationRow) => number(r.wasted) },
      { key: 'released', label: 'المحرر', value: (r: MaterialsReconciliationRow) => number(r.released) },
      { key: 'retained', label: 'المحتجز', value: (r: MaterialsReconciliationRow) => number(r.retained) },
    ],
  },
  {
    key: 'production-time',
    label: 'زمن الإنتاج',
    description: 'التاريخ المخطط والفعلي لكل بند، ومدة التشغيل، والحصص في الساعة، والتأخير.',
    group: 'الإنتاج',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'production-time',
    filters: COMMON_FILTERS,
    serverSort: 'columns',
    columns: [
      { key: 'meal', label: 'الوجبة', value: (r: ProductionTimeRow) => meal(r.mealNameAr), code: (r: ProductionTimeRow) => r.number, record: line },
      status('kitchenLineStatus'),
      { key: 'planned', label: 'التاريخ المخطط', value: (r: ProductionTimeRow) => formatDateOnly(r.plannedDate) },
      { key: 'ready', label: 'الجاهزية المتوقعة', value: (r: ProductionTimeRow) => formatDateOnly(r.estReadyDate) },
      { key: 'first', label: 'أول تشغيل', value: (r: ProductionTimeRow) => formatInstantCairo(r.firstRunAtUtc) },
      { key: 'last', label: 'آخر تشغيل', value: (r: ProductionTimeRow) => formatInstantCairo(r.lastRunAtUtc) },
      { key: 'runs', label: 'دفعات التشغيل', value: (r: ProductionTimeRow) => number(r.runCount) },
      { key: 'hours', label: 'الساعات', value: (r: ProductionTimeRow) => number(r.hours) },
      { key: 'produced', label: 'الحصص المنتجة', value: (r: ProductionTimeRow) => number(r.producedServings) },
      { key: 'perHour', label: 'حصص في الساعة', value: (r: ProductionTimeRow) => optional(r.servingsPerHour) },
      { key: 'delay', label: 'التأخير (يوم)', value: (r: ProductionTimeRow) => optional(r.delayDays) },
    ],
  },
  {
    key: 'cost-per-serving',
    label: 'تكلفة الحصة حسب الوجبة',
    description: 'أدنى ومتوسط وأعلى تكلفة حصة عبر البنود المغلقة، مقارنة بتقدير الوصفة.',
    group: 'الإنتاج',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'cost-per-serving',
    filters: COMMON_FILTERS,
    serverSort: 'columns',
    columns: [
      { key: 'meal', label: 'الوجبة', value: (r: CostPerServingRow) => meal(r.mealNameAr) },
      { key: 'lines', label: 'البنود', value: (r: CostPerServingRow) => number(r.lines) },
      { key: 'servings', label: 'الحصص', value: (r: CostPerServingRow) => number(r.servings) },
      { key: 'min', label: 'الأدنى', value: (r: CostPerServingRow) => money(r.min), needs: COSTING_VIEW },
      { key: 'avg', label: 'المتوسط', value: (r: CostPerServingRow) => money(r.average), needs: COSTING_VIEW },
      { key: 'max', label: 'الأعلى', value: (r: CostPerServingRow) => money(r.max), needs: COSTING_VIEW },
      { key: 'est', label: 'تقدير الوصفة', value: (r: CostPerServingRow) => money(r.estimate), needs: COSTING_VIEW },
      { key: 'variance', label: 'الفرق', value: (r: CostPerServingRow) => money(r.variance), needs: COSTING_VIEW },
    ],
  },
  {
    key: 'transfers',
    label: 'التحويلات إلى المطبخ',
    description: 'ما أُرسل من المخزن إلى المطبخ وما استُلم، وفاقد النقل وقيمته وسببه.',
    group: 'المواد والمخزن',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'transfers',
    filters: COMMON_FILTERS,
    serverSort: 'columns',
    columns: [
      { key: 'item', label: 'الصنف', value: (r: TransferReportRow) => r.itemNameAr ?? '—', code: (r: TransferReportRow) => r.number },
      status('kitchenTransferStatus'),
      { key: 'line', label: 'البند', value: (r: TransferReportRow) => r.lineNumber ?? '—' },
      { key: 'sent', label: 'المرسل', value: (r: TransferReportRow) => number(r.sent) },
      { key: 'received', label: 'المستلم', value: (r: TransferReportRow) => number(r.received) },
      { key: 'loss', label: 'فاقد النقل', value: (r: TransferReportRow) => number(r.transitLoss) },
      { key: 'lossValue', label: 'قيمة الفاقد', value: (r: TransferReportRow) => money(r.transitLossValue), needs: COSTING_VIEW },
      { key: 'reason', label: 'سبب النقص', value: (r: TransferReportRow) => r.shortfallReason || '—' },
      { key: 'at', label: 'وقت الاستلام', value: (r: TransferReportRow) => formatInstantCairo(r.receivedAtUtc) },
    ],
  },
  {
    key: 'distribution',
    label: 'صرف الوجبات',
    description: 'المنتج والمصروف والهدر والمتبقي لكل وجبة، والصرف حسب الجهة، وحسب الكفيل.',
    group: 'الوجبات',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'distribution',
    filters: COMMON_FILTERS,
    tables: [
      {
        title: 'حسب الوجبة',
        rows: (d) => (d as DistributionReport).byMeal,
        columns: [
          { key: 'meal', label: 'الوجبة', value: (r: DistributionMealRow) => meal(r.mealNameAr) },
          { key: 'produced', label: 'المنتج', value: (r: DistributionMealRow) => number(r.produced), sort: (r: DistributionMealRow) => r.produced },
          { key: 'distributed', label: 'المصروف', value: (r: DistributionMealRow) => number(r.distributed), sort: (r: DistributionMealRow) => r.distributed },
          { key: 'wasted', label: 'الهدر', value: (r: DistributionMealRow) => number(r.wasted), sort: (r: DistributionMealRow) => r.wasted },
          { key: 'remaining', label: 'المتبقي', value: (r: DistributionMealRow) => number(r.remaining), sort: (r: DistributionMealRow) => r.remaining },
        ],
      },
      {
        title: 'حسب المستلم',
        rows: (d) => (d as DistributionReport).byMode,
        columns: [
          { key: 'mode', label: 'المستلم', value: (r: DistributionModeRow) => enumLabel('mealDistributionMode', r.mode) },
          { key: 'meal', label: 'الوجبة', value: (r: DistributionModeRow) => meal(r.mealNameAr) },
          { key: 'count', label: 'أذون الصرف', value: (r: DistributionModeRow) => number(r.distributions), sort: (r: DistributionModeRow) => r.distributions },
          { key: 'dispatched', label: 'المصروف', value: (r: DistributionModeRow) => number(r.dispatched), sort: (r: DistributionModeRow) => r.dispatched },
          { key: 'delivered', label: 'المسلَّم', value: (r: DistributionModeRow) => number(r.delivered), sort: (r: DistributionModeRow) => r.delivered },
          { key: 'families', label: 'الأسر', value: (r: DistributionModeRow) => number(r.families), sort: (r: DistributionModeRow) => r.families },
        ],
      },
      {
        title: 'حسب الكفيل',
        rows: (d) => (d as DistributionReport).bySponsor,
        columns: [
          { key: 'sponsor', label: 'الكفيل', value: (r: DistributionSponsorRow) => r.sponsorNameAr ?? 'بلا كفيل' },
          { key: 'meal', label: 'الوجبة', value: (r: DistributionSponsorRow) => meal(r.mealNameAr) },
          { key: 'produced', label: 'المنتج', value: (r: DistributionSponsorRow) => number(r.produced), sort: (r: DistributionSponsorRow) => r.produced },
          { key: 'distributed', label: 'المصروف', value: (r: DistributionSponsorRow) => number(r.distributed), sort: (r: DistributionSponsorRow) => r.distributed },
          { key: 'wasted', label: 'الهدر', value: (r: DistributionSponsorRow) => number(r.wasted), sort: (r: DistributionSponsorRow) => r.wasted },
        ],
      },
    ],
  },
  {
    key: 'expiry',
    label: 'صلاحية الوجبات',
    description: 'دفعات الوجبات القريبة من الانتهاء والمنتهية، والخسائر من الهدر بسبب انتهاء الصلاحية.',
    group: 'الوجبات',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'expiry',
    filters: [
      { param: 'fundId', label: 'الصندوق', kind: 'fund' },
      { param: 'warehouseId', label: 'المخزن', kind: 'warehouse' },
      { param: 'mealId', label: 'الوجبة', kind: 'meal' },
      { param: 'withinHours', label: 'خلال (ساعة)', kind: 'number' },
    ],
    metrics: (d) => [{ label: 'نافذة القرب من الانتهاء', value: `${number((d as ExpiryReport).withinHours)} ساعة` }],
    tables: [
      {
        title: 'الدفعات',
        rows: (d) => (d as ExpiryReport).batches,
        columns: [
          { key: 'meal', label: 'الوجبة', value: (r: ExpiryBatchRow) => meal(r.mealNameAr), code: (r: ExpiryBatchRow) => r.number },
          { key: 'produced', label: 'المنتج', value: (r: ExpiryBatchRow) => number(r.produced), sort: (r: ExpiryBatchRow) => r.produced },
          { key: 'remaining', label: 'المتبقي', value: (r: ExpiryBatchRow) => number(r.remaining), sort: (r: ExpiryBatchRow) => r.remaining },
          { key: 'useBy', label: 'صالحة حتى', value: (r: ExpiryBatchRow) => formatInstantCairo(r.useByUtc), sort: (r: ExpiryBatchRow) => timeOf(r.useByUtc) },
          { key: 'state', label: 'الحالة', value: (r: ExpiryBatchRow) => (r.isExpired ? 'منتهية' : 'قريبة من الانتهاء'), tone: (r: ExpiryBatchRow) => (r.isExpired ? 'danger' : 'warning') },
          { key: 'value', label: 'القيمة', value: (r: ExpiryBatchRow) => money(r.value), sort: (r: ExpiryBatchRow) => r.value },
        ],
      },
      {
        title: 'الخسائر',
        rows: (d) => (d as ExpiryReport).losses,
        columns: [
          { key: 'meal', label: 'الوجبة', value: (r: ExpiryLossRow) => meal(r.mealNameAr) },
          { key: 'servings', label: 'الحصص المهدرة', value: (r: ExpiryLossRow) => number(r.servings), sort: (r: ExpiryLossRow) => r.servings },
          { key: 'value', label: 'القيمة', value: (r: ExpiryLossRow) => money(r.value), sort: (r: ExpiryLossRow) => r.value },
        ],
      },
    ],
  },
];

/** FIX-K3: the five row reports added on the hub (API `KitchenRowReports.cs`). The store stock is a balance as of now, so it
 * takes no filter. */
const KITCHEN_REPORTS_ADDED: readonly KitchenReportDef[] = [
  {
    key: 'meal-waste',
    label: 'هالك الوجبات',
    description: 'كل هدر للوجبات الجاهزة: الوجبة والدفعة والحصص والسبب والقيمة.',
    group: 'الوجبات',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'meal-waste',
    filters: COMMON_FILTERS,
    serverSort: 'columns',
    columns: [
      { key: 'meal', label: 'الوجبة', value: (r: MealWasteReportRow) => meal(r.mealNameAr), code: (r: MealWasteReportRow) => r.number },
      { key: 'date', label: 'التاريخ', value: (r: MealWasteReportRow) => formatDateOnly(r.date) },
      { key: 'batch', label: 'الدفعة', value: (r: MealWasteReportRow) => r.batchNumber },
      { key: 'line', label: 'البند', value: (r: MealWasteReportRow) => text(r.lineNumber) },
      { key: 'qty', label: 'الحصص', value: (r: MealWasteReportRow) => number(r.quantity) },
      { key: 'reason', label: 'السبب', value: (r: MealWasteReportRow) => enumLabel('mealWasteReason', r.reason) },
      { key: 'value', label: 'القيمة', value: (r: MealWasteReportRow) => money(r.value), needs: COSTING_VIEW },
    ],
  },
  {
    key: 'write-offs',
    label: 'شطب المواد',
    description: 'كل صنف شُطب من مخزن المطبخ: البند والسبب والكمية والقيمة.',
    group: 'المواد والمخزن',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'write-offs',
    filters: COMMON_FILTERS,
    serverSort: 'columns',
    columns: [
      { key: 'item', label: 'الصنف', value: (r: WriteOffReportRow) => text(r.itemNameAr), code: (r: WriteOffReportRow) => r.number },
      { key: 'date', label: 'التاريخ', value: (r: WriteOffReportRow) => formatDateOnly(r.date) },
      { key: 'line', label: 'البند', value: (r: WriteOffReportRow) => text(r.lineNumber) },
      { key: 'reason', label: 'السبب', value: (r: WriteOffReportRow) => enumLabel('materialWriteOffReason', r.reason) },
      status('kitchenDocumentStatus'),
      { key: 'qty', label: 'الكمية', value: (r: WriteOffReportRow) => number(r.qty) },
      { key: 'value', label: 'القيمة', value: (r: WriteOffReportRow) => money(r.value), needs: COSTING_VIEW },
    ],
  },
  {
    key: 'returns',
    label: 'المرتجعات',
    description: 'كل صنف أُرجع من المطبخ إلى المخزن الرئيسي: البند والكمية والقيمة ومستند التحويل.',
    group: 'المواد والمخزن',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'returns',
    filters: COMMON_FILTERS,
    serverSort: 'columns',
    columns: [
      { key: 'item', label: 'الصنف', value: (r: ReturnReportRow) => text(r.itemNameAr), code: (r: ReturnReportRow) => r.number },
      { key: 'date', label: 'التاريخ', value: (r: ReturnReportRow) => formatDateOnly(r.date) },
      { key: 'line', label: 'البند', value: (r: ReturnReportRow) => text(r.lineNumber) },
      status('kitchenDocumentStatus'),
      { key: 'qty', label: 'الكمية', value: (r: ReturnReportRow) => number(r.qty) },
      { key: 'value', label: 'القيمة', value: (r: ReturnReportRow) => money(r.value), needs: COSTING_VIEW },
      { key: 'doc', label: 'مستند التحويل', value: (r: ReturnReportRow) => text(r.documentNumber) },
    ],
  },
  {
    key: 'store-stock',
    label: 'مخزون مخزن المطبخ',
    description: 'رصيد كل صنف في مخزن المطبخ الآن: المحتجز للبنود والمشترك والقيمة.',
    group: 'المواد والمخزن',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'store-stock',
    filters: [],
    serverSort: 'columns',
    columns: [
      { key: 'item', label: 'الصنف', value: (r: StoreStockReportRow) => text(r.itemNameAr) },
      { key: 'store', label: 'المخزن', value: (r: StoreStockReportRow) => text(r.storeNameAr) },
      { key: 'qty', label: 'الرصيد', value: (r: StoreStockReportRow) => number(r.qty) },
      { key: 'attributed', label: 'المحتجز للبنود', value: (r: StoreStockReportRow) => number(r.attributed) },
      { key: 'shared', label: 'المشترك', value: (r: StoreStockReportRow) => number(r.shared) },
      { key: 'rate', label: 'السعر', value: (r: StoreStockReportRow) => money(r.rate), needs: COSTING_VIEW },
      { key: 'value', label: 'القيمة', value: (r: StoreStockReportRow) => money(r.value), needs: COSTING_VIEW },
    ],
  },
  {
    key: 'extras',
    label: 'المواد الإضافية',
    description: 'كل طلب مادة إضافية لبند إنتاج: النوع والسبب والتحميل والحالة والقيمة التقديرية.',
    group: 'الإنتاج',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'extras',
    filters: COMMON_FILTERS,
    serverSort: 'columns',
    columns: [
      { key: 'item', label: 'الصنف', value: (r: ExtraReportRow) => text(r.itemNameAr), code: (r: ExtraReportRow) => r.number },
      { key: 'date', label: 'التاريخ', value: (r: ExtraReportRow) => formatDateOnly(r.date) },
      { key: 'line', label: 'البند', value: (r: ExtraReportRow) => text(r.lineNumber) },
      { key: 'meal', label: 'الوجبة', value: (r: ExtraReportRow) => meal(r.mealNameAr) },
      { key: 'kind', label: 'النوع', value: (r: ExtraReportRow) => enumLabel('extraKind', r.kind) },
      { key: 'qty', label: 'الكمية', value: (r: ExtraReportRow) => number(r.quantity) },
      { key: 'reason', label: 'السبب', value: (r: ExtraReportRow) => enumLabel('extraReason', r.reason) },
      { key: 'charge', label: 'التحميل', value: (r: ExtraReportRow) => enumLabel('extraCharge', r.charge) },
      status('extraStatus'),
      { key: 'value', label: 'القيمة التقديرية', value: (r: ExtraReportRow) => money(r.estimatedValue), needs: COSTING_VIEW },
    ],
  },
];

/** Every kitchen report: the summary, the KV2 ones, then FIX-K3's five. */
export const KITCHEN_REPORTS: readonly KitchenReportDef[] = [OVERVIEW_REPORT, ...KV2_REPORTS, ...KITCHEN_REPORTS_ADDED];

export function mayRunKitchenReport(def: KitchenReportDef, has: (permission: string) => boolean): boolean {
  return [def.permission].flat().some(has);
}

export function findKitchenReport(key: string): KitchenReportDef | undefined {
  return KITCHEN_REPORTS.find((r) => r.key === key);
}
