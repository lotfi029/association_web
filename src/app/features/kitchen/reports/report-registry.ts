import { formatDateOnly, formatInstantCairo } from '@core/date/date';
import { money, number } from '@core/format/format';
import type { ReferenceStore } from '@data/reference/reference-store';
import type {
  CostPerServingRow,
  DistributionDestinationRow,
  DistributionMealRow,
  DistributionReport,
  DistributionSponsorRow,
  ExpiryBatchRow,
  ExpiryLossRow,
  ExpiryReport,
  ExtraReportRow,
  MaterialsReconciliationRow,
  MealWasteReportRow,
  MissedReportRow,
  PlanningHistoryRow,
  ProductionCostRow,
  ProductionTimeRow,
  RequestReportRow,
  ReturnReportRow,
  StoreStockReportRow,
  TransferReportRow,
  WriteOffReportRow,
} from '@data/kitchen/models/kv2.model';
import { enumLabel } from '@util/enum-labels';

export interface KitchenReportCtx {
  readonly referenceStore: ReferenceStore;
}

/** The filters every KV2 row report takes (`ReportEndpoints.cs`); `withinHours` is the expiry report's own. */
export type KitchenReportFilterKind = 'kitchen' | 'season' | 'meal' | 'date' | 'number';

export interface KitchenReportFilterDef {
  readonly param: string;
  readonly label: string;
  readonly kind: KitchenReportFilterKind;
  readonly required?: boolean;
}

export interface KitchenReportColumnDef<TRow> {
  readonly key: string;
  readonly label: string;
  /** Method-shorthand (bivariant), so a typed column list satisfies `KitchenReportColumnDef<unknown>`. */
  value(row: TRow, ctx: KitchenReportCtx): string;
}

/** One table of an object report (`distribution`, `expiry`): its rows read from the response. */
export interface KitchenReportTableDef {
  readonly title: string;
  rows(data: unknown): readonly unknown[];
  readonly columns: readonly KitchenReportColumnDef<unknown>[];
}

/**
 * KW7 (BRD §15, RP-2…RP-14): one Kitchen V2 report under `/api/kitchen/reports/<route>`. A row report (`columns`) pages
 * with `page` + `pageSize` (0-based, X-Total-Count); an object report (`tables`) answers several tables at once and is not
 * paged. FIX-K4: every row report downloads the server's CSV (`?format=csv`, `Kitchen.Reports.Export`). Money is null
 * without `Kitchen.Costing.View` — `money()` shows «—».
 */
export interface KitchenReportDef {
  readonly key: string;
  readonly label: string;
  readonly description: string;
  /** UIA-R [W5]: the params the report does not run without (equals the filters marked `required`). */
  readonly requires: readonly string[];
  readonly permission: string;
  readonly route: string;
  readonly filters: readonly KitchenReportFilterDef[];
  readonly columns?: readonly KitchenReportColumnDef<unknown>[];
  readonly tables?: readonly KitchenReportTableDef[];
  metrics?(data: unknown): readonly { readonly label: string; readonly value: string }[];
}

const REPORTS_VIEW = 'Kitchen.Reports.View';

const COMMON_FILTERS: readonly KitchenReportFilterDef[] = [
  { param: 'kitchenId', label: 'المطبخ', kind: 'kitchen' },
  { param: 'seasonId', label: 'الموسم', kind: 'season' },
  { param: 'mealId', label: 'الوجبة', kind: 'meal' },
  { param: 'from', label: 'من تاريخ', kind: 'date' },
  { param: 'to', label: 'إلى تاريخ', kind: 'date' },
];

const meal = (name: string | null) => name ?? '—';
const optional = (v: number | null) => (v === null ? '—' : number(v));
const lineStatus = (s: string) => enumLabel('kitchenLineStatus', s);
const signed = (v: number) => (v > 0 ? `+${number(v)}` : number(v));
const text = (v: string | null) => (v && v.trim() ? v : '—');

/** The planning-history action words (`SeasonMealPlanHistory.Action`, and «StatusChanged» for an operational plan). */
const HISTORY_ACTION: Readonly<Record<string, string>> = {
  Added: 'أُضيفت الوجبة للخطة',
  AutoAdded: 'أُضيفت تلقائيًا',
  TargetChanged: 'تغيّر المستهدف',
  StatusChanged: 'تغيّرت الحالة',
};
const HISTORY_KIND: Readonly<Record<string, string>> = { MealPlan: 'خطة وجبة', OperationalPlan: 'خطة تشغيلية' };

const KV2_REPORTS: readonly KitchenReportDef[] = [
  {
    key: 'missed',
    label: 'الحصص الفائتة حسب السبب',
    description: 'كل خطة تشغيلية انتهت بحصص لم تُنتج: المخطط والمنفذ والفائت وسببه.',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'missed',
    filters: COMMON_FILTERS,
    columns: [
      { key: 'plan', label: 'الخطة', value: (r: MissedReportRow) => `${r.planNameAr} (${r.planNumber})` },
      { key: 'meal', label: 'الوجبة', value: (r: MissedReportRow) => meal(r.mealNameAr) },
      { key: 'period', label: 'الفترة', value: (r: MissedReportRow) => `${formatDateOnly(r.fromDate)} — ${formatDateOnly(r.toDate)}` },
      { key: 'ended', label: 'انتهت في', value: (r: MissedReportRow) => formatDateOnly(r.endedOn) },
      { key: 'planned', label: 'المخطط', value: (r: MissedReportRow) => number(r.planned) },
      { key: 'actual', label: 'المنفذ', value: (r: MissedReportRow) => number(r.actual) },
      { key: 'missed', label: 'الفائت', value: (r: MissedReportRow) => number(r.missed) },
      {
        key: 'reason',
        label: 'السبب',
        value: (r: MissedReportRow) => enumLabel('kitchenMissedReason', r.reason) + (r.reasonText ? ` — ${r.reasonText}` : ''),
      },
    ],
  },
  {
    key: 'planning-history',
    label: 'سجل التخطيط',
    description: 'التغييرات على مستهدفات الوجبات وحالات الخطط التشغيلية: متى ومن وماذا.',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'planning-history',
    filters: COMMON_FILTERS,
    columns: [
      { key: 'at', label: 'الوقت', value: (r: PlanningHistoryRow) => formatInstantCairo(r.atUtc) },
      { key: 'kind', label: 'النوع', value: (r: PlanningHistoryRow) => HISTORY_KIND[r.kind] ?? '—' },
      { key: 'number', label: 'الرقم', value: (r: PlanningHistoryRow) => r.number ?? '—' },
      { key: 'meal', label: 'الوجبة', value: (r: PlanningHistoryRow) => meal(r.mealNameAr) },
      { key: 'action', label: 'الإجراء', value: (r: PlanningHistoryRow) => HISTORY_ACTION[r.action] ?? '—' },
      {
        key: 'change',
        label: 'التغيير',
        value: (r: PlanningHistoryRow) => {
          if (r.oldTarget !== null || r.newTarget !== null) return `${optional(r.oldTarget)} ← ${optional(r.newTarget)}`;
          if (r.toStatus) return `${r.fromStatus ? enumLabel('kitchenPlanStatus', r.fromStatus) : '—'} ← ${enumLabel('kitchenPlanStatus', r.toStatus)}`;
          return '—';
        },
      },
      {
        key: 'by',
        label: 'بواسطة',
        value: (r: PlanningHistoryRow, c) => (r.employeeId ? (c.referenceStore.employeeNames().get(r.employeeId)?.fullNameAr ?? '—') : 'النظام'),
      },
      { key: 'note', label: 'ملاحظة', value: (r: PlanningHistoryRow) => r.note || '—' },
    ],
  },
  {
    key: 'production-cost',
    label: 'تكلفة الإنتاج',
    description: 'لكل بند: التكلفة التقديرية والفعلية، وتكلفة الحصة، والهدر والمواد الإضافية، والفرق عن التقدير.',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'production-cost',
    filters: COMMON_FILTERS,
    columns: [
      { key: 'number', label: 'البند', value: (r: ProductionCostRow) => r.number },
      { key: 'meal', label: 'الوجبة', value: (r: ProductionCostRow) => meal(r.mealNameAr) },
      { key: 'status', label: 'الحالة', value: (r: ProductionCostRow) => lineStatus(r.status) },
      { key: 'date', label: 'التاريخ المخطط', value: (r: ProductionCostRow) => formatDateOnly(r.plannedDate) },
      { key: 'servings', label: 'الحصص (منتج / مخطط)', value: (r: ProductionCostRow) => `${number(r.producedServings)} / ${number(r.plannedServings)}` },
      { key: 'est', label: 'التكلفة التقديرية', value: (r: ProductionCostRow) => money(r.estCost) },
      { key: 'actual', label: 'التكلفة الفعلية', value: (r: ProductionCostRow) => money(r.actualCost) },
      { key: 'per', label: 'تكلفة الحصة', value: (r: ProductionCostRow) => money(r.actualPerServing) },
      { key: 'estPer', label: 'تقدير الحصة', value: (r: ProductionCostRow) => money(r.estPerServing) },
      { key: 'waste', label: 'الهدر', value: (r: ProductionCostRow) => money(r.wasteCost) },
      { key: 'extras', label: 'مواد إضافية', value: (r: ProductionCostRow) => money(r.extrasCost) },
      { key: 'overhead', label: 'إضافية على المصاريف', value: (r: ProductionCostRow) => money(r.overheadExtras) },
      { key: 'variance', label: 'فرق الحصة', value: (r: ProductionCostRow) => money(r.variance) },
    ],
  },
  {
    key: 'materials',
    label: 'تسوية المواد',
    description: 'لكل بند وصنف: المخطط والمستلم والمأخوذ من المشترك والمرتجع والمستهلك والهدر والمحرر والمحتجز.',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'materials',
    filters: COMMON_FILTERS,
    columns: [
      { key: 'line', label: 'البند', value: (r: MaterialsReconciliationRow) => r.lineNumber },
      { key: 'meal', label: 'الوجبة', value: (r: MaterialsReconciliationRow) => meal(r.mealNameAr) },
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
    requires: [],
    permission: REPORTS_VIEW,
    route: 'production-time',
    filters: COMMON_FILTERS,
    columns: [
      { key: 'number', label: 'البند', value: (r: ProductionTimeRow) => r.number },
      { key: 'meal', label: 'الوجبة', value: (r: ProductionTimeRow) => meal(r.mealNameAr) },
      { key: 'status', label: 'الحالة', value: (r: ProductionTimeRow) => lineStatus(r.status) },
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
    key: 'production-requests',
    label: 'طلبات الإنتاج',
    description: 'كل طلب مع بنوده: المخطط والمنتج والزيادة أو النقص، والتكلفة الفعلية وتكلفة الحصة والهدر.',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'production-requests',
    filters: COMMON_FILTERS,
    columns: [
      { key: 'number', label: 'الطلب', value: (r: RequestReportRow) => r.number },
      { key: 'date', label: 'تاريخ الطلب', value: (r: RequestReportRow) => formatDateOnly(r.requestedOn) },
      { key: 'status', label: 'الحالة', value: (r: RequestReportRow) => enumLabel('kitchenRequestStatus', r.status) },
      { key: 'lines', label: 'البنود', value: (r: RequestReportRow) => number(r.lines.length) },
      {
        key: 'meals',
        label: 'الوجبات',
        value: (r: RequestReportRow) => [...new Set(r.lines.map((l) => l.mealNameAr ?? '—'))].join('، ') || '—',
      },
      { key: 'planned', label: 'المخطط', value: (r: RequestReportRow) => number(r.plannedServings) },
      { key: 'produced', label: 'المنتج', value: (r: RequestReportRow) => number(r.producedServings) },
      { key: 'overUnder', label: 'زيادة / نقص', value: (r: RequestReportRow) => signed(r.overUnder) },
      { key: 'cost', label: 'التكلفة الفعلية', value: (r: RequestReportRow) => money(r.actualCost) },
      { key: 'per', label: 'تكلفة الحصة', value: (r: RequestReportRow) => money(r.actualPerServing) },
      { key: 'waste', label: 'الهدر', value: (r: RequestReportRow) => money(r.wasteCost) },
    ],
  },
  {
    key: 'cost-per-serving',
    label: 'تكلفة الحصة حسب الوجبة',
    description: 'أدنى ومتوسط وأعلى تكلفة حصة عبر البنود المغلقة، مقارنة بتقدير الوصفة.',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'cost-per-serving',
    filters: COMMON_FILTERS,
    columns: [
      { key: 'meal', label: 'الوجبة', value: (r: CostPerServingRow) => meal(r.mealNameAr) },
      { key: 'lines', label: 'البنود', value: (r: CostPerServingRow) => number(r.lines) },
      { key: 'servings', label: 'الحصص', value: (r: CostPerServingRow) => number(r.servings) },
      { key: 'min', label: 'الأدنى', value: (r: CostPerServingRow) => money(r.min) },
      { key: 'avg', label: 'المتوسط', value: (r: CostPerServingRow) => money(r.average) },
      { key: 'max', label: 'الأعلى', value: (r: CostPerServingRow) => money(r.max) },
      { key: 'est', label: 'تقدير الوصفة', value: (r: CostPerServingRow) => money(r.estimate) },
      { key: 'variance', label: 'الفرق', value: (r: CostPerServingRow) => money(r.variance) },
    ],
  },
  {
    key: 'transfers',
    label: 'التحويلات إلى المطبخ',
    description: 'ما أُرسل من المخزن إلى المطبخ وما استُلم، وفاقد النقل وقيمته وسببه.',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'transfers',
    filters: COMMON_FILTERS,
    columns: [
      { key: 'number', label: 'التحويل', value: (r: TransferReportRow) => r.number },
      { key: 'status', label: 'الحالة', value: (r: TransferReportRow) => enumLabel('kitchenTransferStatus', r.status) },
      { key: 'line', label: 'البند', value: (r: TransferReportRow) => r.lineNumber ?? '—' },
      { key: 'item', label: 'الصنف', value: (r: TransferReportRow) => r.itemNameAr ?? '—' },
      { key: 'sent', label: 'المرسل', value: (r: TransferReportRow) => number(r.sent) },
      { key: 'received', label: 'المستلم', value: (r: TransferReportRow) => number(r.received) },
      { key: 'loss', label: 'فاقد النقل', value: (r: TransferReportRow) => number(r.transitLoss) },
      { key: 'lossValue', label: 'قيمة الفاقد', value: (r: TransferReportRow) => money(r.transitLossValue) },
      { key: 'reason', label: 'سبب النقص', value: (r: TransferReportRow) => r.shortfallReason || '—' },
      { key: 'at', label: 'وقت الاستلام', value: (r: TransferReportRow) => formatInstantCairo(r.receivedAtUtc) },
    ],
  },
  {
    key: 'distribution',
    label: 'صرف الوجبات',
    description: 'المنتج والمصروف والهدر والمتبقي لكل وجبة، والصرف حسب الجهة، وحسب الراعي.',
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
          { key: 'produced', label: 'المنتج', value: (r: DistributionMealRow) => number(r.produced) },
          { key: 'distributed', label: 'المصروف', value: (r: DistributionMealRow) => number(r.distributed) },
          { key: 'wasted', label: 'الهدر', value: (r: DistributionMealRow) => number(r.wasted) },
          { key: 'remaining', label: 'المتبقي', value: (r: DistributionMealRow) => number(r.remaining) },
        ],
      },
      {
        title: 'حسب الجهة',
        rows: (d) => (d as DistributionReport).byDestination,
        columns: [
          { key: 'mode', label: 'النوع', value: (r: DistributionDestinationRow) => enumLabel('mealDistributionMode', r.mode) },
          {
            key: 'destination',
            label: 'الجهة',
            value: (r: DistributionDestinationRow) =>
              r.destinationNameAr ? `${r.destinationNameAr}${r.destinationType ? ` (${enumLabel('destinationType', r.destinationType)})` : ''}` : '—',
          },
          { key: 'meal', label: 'الوجبة', value: (r: DistributionDestinationRow) => meal(r.mealNameAr) },
          { key: 'count', label: 'أذون الصرف', value: (r: DistributionDestinationRow) => number(r.distributions) },
          { key: 'dispatched', label: 'المصروف', value: (r: DistributionDestinationRow) => number(r.dispatched) },
          { key: 'delivered', label: 'المسلَّم', value: (r: DistributionDestinationRow) => number(r.delivered) },
          { key: 'families', label: 'الأسر', value: (r: DistributionDestinationRow) => number(r.families) },
        ],
      },
      {
        title: 'حسب الراعي',
        rows: (d) => (d as DistributionReport).bySponsor,
        columns: [
          { key: 'sponsor', label: 'الراعي', value: (r: DistributionSponsorRow) => r.sponsorNameAr ?? 'بلا راعٍ' },
          { key: 'meal', label: 'الوجبة', value: (r: DistributionSponsorRow) => meal(r.mealNameAr) },
          { key: 'produced', label: 'المنتج', value: (r: DistributionSponsorRow) => number(r.produced) },
          { key: 'distributed', label: 'المصروف', value: (r: DistributionSponsorRow) => number(r.distributed) },
          { key: 'wasted', label: 'الهدر', value: (r: DistributionSponsorRow) => number(r.wasted) },
        ],
      },
    ],
  },
  {
    key: 'expiry',
    label: 'صلاحية الوجبات',
    description: 'دفعات الوجبات القريبة من الانتهاء والمنتهية، والخسائر من الهدر بسبب انتهاء الصلاحية.',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'expiry',
    filters: [
      { param: 'kitchenId', label: 'المطبخ', kind: 'kitchen' },
      { param: 'seasonId', label: 'الموسم', kind: 'season' },
      { param: 'mealId', label: 'الوجبة', kind: 'meal' },
      { param: 'withinHours', label: 'خلال (ساعة)', kind: 'number' },
    ],
    metrics: (d) => [{ label: 'نافذة القرب من الانتهاء', value: `${number((d as ExpiryReport).withinHours)} ساعة` }],
    tables: [
      {
        title: 'الدفعات',
        rows: (d) => (d as ExpiryReport).batches,
        columns: [
          { key: 'number', label: 'الدفعة', value: (r: ExpiryBatchRow) => r.number },
          { key: 'meal', label: 'الوجبة', value: (r: ExpiryBatchRow) => meal(r.mealNameAr) },
          { key: 'produced', label: 'المنتج', value: (r: ExpiryBatchRow) => number(r.produced) },
          { key: 'remaining', label: 'المتبقي', value: (r: ExpiryBatchRow) => number(r.remaining) },
          { key: 'useBy', label: 'صالحة حتى', value: (r: ExpiryBatchRow) => formatInstantCairo(r.useByUtc) },
          { key: 'state', label: 'الحالة', value: (r: ExpiryBatchRow) => (r.isExpired ? 'منتهية' : 'قريبة من الانتهاء') },
          { key: 'value', label: 'القيمة', value: (r: ExpiryBatchRow) => money(r.value) },
        ],
      },
      {
        title: 'الخسائر',
        rows: (d) => (d as ExpiryReport).losses,
        columns: [
          { key: 'meal', label: 'الوجبة', value: (r: ExpiryLossRow) => meal(r.mealNameAr) },
          { key: 'servings', label: 'الحصص المهدرة', value: (r: ExpiryLossRow) => number(r.servings) },
          { key: 'value', label: 'القيمة', value: (r: ExpiryLossRow) => money(r.value) },
        ],
      },
    ],
  },
];

/** FIX-K3: the five row reports added on the hub (API `KitchenRowReports.cs`). The store stock is a balance as of now, so it
 * filters by kitchen only. */
const KITCHEN_REPORTS_ADDED: readonly KitchenReportDef[] = [
  {
    key: 'meal-waste',
    label: 'هالك الوجبات',
    description: 'كل هدر للوجبات الجاهزة: الوجبة والدفعة والحصص والسبب والقيمة.',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'meal-waste',
    filters: COMMON_FILTERS,
    columns: [
      { key: 'number', label: 'الرقم', value: (r: MealWasteReportRow) => r.number },
      { key: 'kitchen', label: 'المطبخ', value: (r: MealWasteReportRow) => text(r.kitchenNameAr) },
      { key: 'date', label: 'التاريخ', value: (r: MealWasteReportRow) => formatDateOnly(r.date) },
      { key: 'meal', label: 'الوجبة', value: (r: MealWasteReportRow) => meal(r.mealNameAr) },
      { key: 'batch', label: 'الدفعة', value: (r: MealWasteReportRow) => r.batchNumber },
      { key: 'line', label: 'البند', value: (r: MealWasteReportRow) => text(r.lineNumber) },
      { key: 'qty', label: 'الحصص', value: (r: MealWasteReportRow) => number(r.quantity) },
      { key: 'reason', label: 'السبب', value: (r: MealWasteReportRow) => enumLabel('mealWasteReason', r.reason) },
      { key: 'value', label: 'القيمة', value: (r: MealWasteReportRow) => money(r.value) },
    ],
  },
  {
    key: 'write-offs',
    label: 'شطب المواد',
    description: 'كل صنف شُطب من مخزن المطبخ: البند والسبب والكمية والقيمة.',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'write-offs',
    filters: COMMON_FILTERS,
    columns: [
      { key: 'number', label: 'الرقم', value: (r: WriteOffReportRow) => r.number },
      { key: 'kitchen', label: 'المطبخ', value: (r: WriteOffReportRow) => text(r.kitchenNameAr) },
      { key: 'date', label: 'التاريخ', value: (r: WriteOffReportRow) => formatDateOnly(r.date) },
      { key: 'line', label: 'البند', value: (r: WriteOffReportRow) => text(r.lineNumber) },
      { key: 'reason', label: 'السبب', value: (r: WriteOffReportRow) => enumLabel('materialWriteOffReason', r.reason) },
      { key: 'status', label: 'الحالة', value: (r: WriteOffReportRow) => enumLabel('kitchenDocumentStatus', r.status) },
      { key: 'item', label: 'الصنف', value: (r: WriteOffReportRow) => text(r.itemNameAr) },
      { key: 'qty', label: 'الكمية', value: (r: WriteOffReportRow) => number(r.qty) },
      { key: 'value', label: 'القيمة', value: (r: WriteOffReportRow) => money(r.value) },
    ],
  },
  {
    key: 'returns',
    label: 'المرتجعات',
    description: 'كل صنف أُرجع من المطبخ إلى المخزن الرئيسي: البند والكمية والقيمة ومستند التحويل.',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'returns',
    filters: COMMON_FILTERS,
    columns: [
      { key: 'number', label: 'الرقم', value: (r: ReturnReportRow) => r.number },
      { key: 'kitchen', label: 'المطبخ', value: (r: ReturnReportRow) => text(r.kitchenNameAr) },
      { key: 'date', label: 'التاريخ', value: (r: ReturnReportRow) => formatDateOnly(r.date) },
      { key: 'line', label: 'البند', value: (r: ReturnReportRow) => text(r.lineNumber) },
      { key: 'status', label: 'الحالة', value: (r: ReturnReportRow) => enumLabel('kitchenDocumentStatus', r.status) },
      { key: 'item', label: 'الصنف', value: (r: ReturnReportRow) => text(r.itemNameAr) },
      { key: 'qty', label: 'الكمية', value: (r: ReturnReportRow) => number(r.qty) },
      { key: 'value', label: 'القيمة', value: (r: ReturnReportRow) => money(r.value) },
      { key: 'doc', label: 'مستند التحويل', value: (r: ReturnReportRow) => text(r.documentNumber) },
    ],
  },
  {
    key: 'store-stock',
    label: 'مخزون مخزن المطبخ',
    description: 'رصيد كل صنف في مخزن كل مطبخ الآن: المحتجز للبنود والمشترك والقيمة.',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'store-stock',
    filters: [{ param: 'kitchenId', label: 'المطبخ', kind: 'kitchen' }],
    columns: [
      { key: 'kitchen', label: 'المطبخ', value: (r: StoreStockReportRow) => text(r.kitchenNameAr) },
      { key: 'store', label: 'المخزن', value: (r: StoreStockReportRow) => text(r.storeNameAr) },
      { key: 'item', label: 'الصنف', value: (r: StoreStockReportRow) => text(r.itemNameAr) },
      { key: 'qty', label: 'الرصيد', value: (r: StoreStockReportRow) => number(r.qty) },
      { key: 'attributed', label: 'المحتجز للبنود', value: (r: StoreStockReportRow) => number(r.attributed) },
      { key: 'shared', label: 'المشترك', value: (r: StoreStockReportRow) => number(r.shared) },
      { key: 'rate', label: 'السعر', value: (r: StoreStockReportRow) => money(r.rate) },
      { key: 'value', label: 'القيمة', value: (r: StoreStockReportRow) => money(r.value) },
    ],
  },
  {
    key: 'extras',
    label: 'المواد الإضافية',
    description: 'كل طلب مادة إضافية لبند إنتاج: النوع والسبب والتحميل والحالة والقيمة التقديرية.',
    requires: [],
    permission: REPORTS_VIEW,
    route: 'extras',
    filters: COMMON_FILTERS,
    columns: [
      { key: 'number', label: 'الرقم', value: (r: ExtraReportRow) => r.number },
      { key: 'kitchen', label: 'المطبخ', value: (r: ExtraReportRow) => text(r.kitchenNameAr) },
      { key: 'date', label: 'التاريخ', value: (r: ExtraReportRow) => formatDateOnly(r.date) },
      { key: 'line', label: 'البند', value: (r: ExtraReportRow) => text(r.lineNumber) },
      { key: 'meal', label: 'الوجبة', value: (r: ExtraReportRow) => meal(r.mealNameAr) },
      { key: 'item', label: 'الصنف', value: (r: ExtraReportRow) => text(r.itemNameAr) },
      { key: 'kind', label: 'النوع', value: (r: ExtraReportRow) => enumLabel('extraKind', r.kind) },
      { key: 'qty', label: 'الكمية', value: (r: ExtraReportRow) => number(r.quantity) },
      { key: 'reason', label: 'السبب', value: (r: ExtraReportRow) => enumLabel('extraReason', r.reason) },
      { key: 'charge', label: 'التحميل', value: (r: ExtraReportRow) => enumLabel('extraCharge', r.charge) },
      { key: 'status', label: 'الحالة', value: (r: ExtraReportRow) => enumLabel('extraStatus', r.status) },
      { key: 'value', label: 'القيمة التقديرية', value: (r: ExtraReportRow) => money(r.estimatedValue) },
    ],
  },
];

/** Every kitchen report: the KV2 ten, then FIX-K3's five. */
export const KITCHEN_REPORTS: readonly KitchenReportDef[] = [...KV2_REPORTS, ...KITCHEN_REPORTS_ADDED];

export function findKitchenReport(key: string): KitchenReportDef | undefined {
  return KITCHEN_REPORTS.find((r) => r.key === key);
}
