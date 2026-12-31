import { addDays, datePresetRange, formatDateOnly, formatDateRange, formatDayMonth, formatInstantCairo, formatMonth, inclusiveDayCount, todayCairo } from '@core/date/date';
import { money, number } from '@core/format/format';
import type {
  KitchenHomeLineCost,
  KitchenHomeRecipient,
  KitchenReportBatch,
  KitchenReportCostPart,
  KitchenReportItem,
  KitchenReportLateLine,
  KitchenReportLeftover,
  KitchenReportNote,
  KitchenReportOverEstimate,
  KitchenReportPeriod,
  KitchenReportPurchaseOrder,
  KitchenReportSponsor,
  KitchenReportsOverview,
} from '@data/kitchen/models/kv2.model';
import type { ReportMetricVm } from '@ui/report-shell/report-view-model';
import { enumLabel } from '@util/enum-labels';
import { timeOf } from '@util/sort-rows';
import { withinHours } from '../shared/expiry-hours';
import { kitchenPill } from '../shared/kitchen-pill';
import type { KitchenReportColumnDef, KitchenReportDef, KitchenReportSectionDef } from './report-registry';

type Overview = KitchenReportsOverview;

/** The API's own limit (`KitchenHomePeriod.MaxDays`): a period of up to three years. */
const MAX_DAYS = 1096;

/** The ready periods, with the unit each is read by. */
export const OVERVIEW_PRESETS = [
  { value: 'last7', label: 'آخر 7 أيام', groupBy: 'day' },
  { value: 'last30', label: 'آخر 30 يومًا', groupBy: 'week' },
  { value: 'thisMonth', label: 'هذا الشهر', groupBy: 'week' },
] as const;
export type OverviewPreset = (typeof OVERVIEW_PRESETS)[number]['value'];

export function overviewRange(preset: OverviewPreset, today = todayCairo()): { readonly from: string; readonly to: string } {
  return preset === 'last30' ? { from: addDays(today, -29), to: today } : datePresetRange(preset, today);
}

/** The line statuses in the order a line moves; a cancelled line is left out. */
const LINE_STATUSES = ['Draft', 'AwaitingMaterials', 'Ready', 'InProduction', 'PartiallyProduced', 'Produced', 'ClosedShort'] as const;
const NOTE_PILLS = { Urgent: ['عاجل', 'danger'], Follow: ['متابعة', 'warning'], Info: ['للعلم', 'info'] } as const;
const notePill = (n: KitchenReportNote) => NOTE_PILLS[n.severity as keyof typeof NOTE_PILLS] ?? NOTE_PILLS.Info;

const percent = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${number(v)}%`);
const lines = (...parts: readonly (string | null)[]) => parts.filter(Boolean).join(' · ');
const nowDetail = 'حتى الآن';

function change(v: number | null | undefined): string {
  if (v === null || v === undefined) return 'لا مقارنة بالفترة السابقة';
  if (v === 0) return 'مثل الفترة السابقة';
  return `${v > 0 ? 'أعلى' : 'أقل'} من الفترة السابقة بنسبة ${percent(Math.abs(v))}`;
}

/** A list the API cuts to its first rows says how many there are. */
const cut = (shown: number, all: number, what: string): readonly string[] =>
  all > shown ? [`يُعرض أول ${number(shown)} من ${number(all)} ${what}.`] : [];

const figure = <T>(key: string, label: string, of: (row: T) => number | null, show: (v: number | null) => string = number): KitchenReportColumnDef<T> => ({
  key,
  label,
  value: (r) => show(of(r)),
  sort: of,
});

interface LineRow {
  readonly lineId: string;
  readonly number: string;
  readonly displayNameAr: string | null;
}
/** A line: its name, its number under it, and its window. */
const lineColumn: KitchenReportColumnDef<LineRow> = {
  key: 'line',
  label: 'البند',
  value: (r) => r.displayNameAr ?? 'بند إنتاج',
  code: (r) => r.number,
  record: (r) => ({ kind: 'kitchenLine', id: r.lineId }),
  sort: (r) => r.displayNameAr ?? r.number,
};
const lineStatusColumn: KitchenReportColumnDef<{ readonly status: string }> = {
  key: 'status',
  label: 'الحالة',
  value: (r) => kitchenPill('kitchenLineStatus', r.status).label,
  tone: (r) => kitchenPill('kitchenLineStatus', r.status).variant,
};
const itemColumn: KitchenReportColumnDef<{ readonly itemId: string; readonly nameAr: string | null }> = {
  key: 'item',
  label: 'المادة',
  value: (r) => r.nameAr ?? '—',
  record: (r) => ({ kind: 'item', id: r.itemId }),
};
const qtyColumn: KitchenReportColumnDef<{ readonly qty: number; readonly unitNameAr: string | null }> = {
  key: 'qty',
  label: 'الكمية',
  value: (r) => `${number(r.qty)} ${r.unitNameAr ?? ''}`.trim(),
  sort: (r) => r.qty,
};

type PeriodRow = KitchenReportPeriod & { readonly groupBy: string };
function periodName(p: PeriodRow): string {
  switch (p.groupBy) {
    case 'month':
      return formatMonth(p.from);
    case 'year':
      return p.from.slice(0, 4);
    case 'week':
      return `${formatDayMonth(p.from)} – ${formatDayMonth(p.to)}`;
    default:
      return formatDateOnly(p.from);
  }
}

interface StatusCount {
  readonly label: string;
  readonly count: number;
}
function statusCounts(d: Overview): readonly StatusCount[] {
  const known = new Set<string>(LINE_STATUSES);
  const count = (status: string) => d.home.linesByStatus.find((r) => r.status === status)?.count ?? 0;
  const rows = LINE_STATUSES.map((status) => ({ label: enumLabel('kitchenLineStatus', status), count: count(status) }));
  const other = d.home.linesByStatus.filter((r) => !known.has(r.status) && r.status !== 'Cancelled').reduce((sum, r) => sum + r.count, 0);
  return other > 0 ? [...rows, { label: 'أخرى', count: other }] : rows;
}

type RecipientRow = KitchenHomeRecipient & { readonly share: number | null };
const recipientTotal = (d: Overview) => d.home.distributedByRecipient.reduce((sum, r) => sum + r.servings, 0);

const hasCost = (d: Overview) => d.cost !== null;
const costPart = (d: Overview, part: string) => d.cost?.parts.find((p) => p.part === part);

const SECTIONS: readonly KitchenReportSectionDef[] = [
  {
    key: 'notes',
    title: 'ملاحظات الفترة',
    tables: [
      {
        title: '',
        empty: 'لا ملاحظات على هذه الفترة.',
        rows: (d: Overview) => d.notes,
        columns: [
          { key: 'severity', label: 'الأهمية', value: (r: KitchenReportNote) => notePill(r)[0], tone: (r: KitchenReportNote) => notePill(r)[1] },
          { key: 'text', label: 'الملاحظة', value: (r: KitchenReportNote) => r.textAr },
        ],
      },
    ],
  },
  {
    key: 'produced',
    title: 'المنتج من المخطط',
    metrics: (d: Overview) => [
      { label: 'أُنتج (حصص)', value: number(d.production.produced), detail: change(d.home.kpis.producedInPeriod.changePercent) },
      { label: 'المخطط (حصص)', value: number(d.production.planned) },
      { label: 'نسبة التنفيذ', value: percent(d.production.planPercent) },
      {
        label: 'صُرف (حصص)',
        value: number(d.production.distributed),
        detail: lines(d.production.distributedPercent === null ? null : `${percent(d.production.distributedPercent)} من المنتج`, change(d.home.kpis.distributedInPeriod.changePercent)),
      },
    ],
    notes: (d: Overview) => [
      `الفترة السابقة للمقارنة: ${formatDateRange(d.previousFrom, d.previousTo)}.`,
      ...(d.periods.some((p) => p.partial) ? ['«فترة جزئية»: الفترة المختارة تبدأ أو تنتهي داخل هذه الوحدة، فأرقامها لجزء منها فقط.'] : []),
    ],
    tables: [
      {
        title: 'الإنتاج على مدى الفترة',
        rows: (d: Overview): readonly PeriodRow[] => d.periods.map((p) => ({ ...p, groupBy: d.groupBy })),
        columns: [
          { key: 'period', label: 'الفترة', value: (r: PeriodRow) => `${periodName(r)}${r.partial ? ' (فترة جزئية)' : ''}`, sort: (r: PeriodRow) => r.from },
          figure('planned', 'مخطط', (r: PeriodRow) => r.planned),
          figure('produced', 'أُنتج', (r: PeriodRow) => r.produced),
          figure('distributed', 'صُرف', (r: PeriodRow) => r.distributed),
          figure('cost', 'تكلفة الوجبة', (r: PeriodRow) => r.costPerServing, money),
        ],
        footer: (d: Overview) => ({
          period: 'الإجمالي',
          planned: number(d.production.planned),
          produced: number(d.production.produced),
          distributed: number(d.production.distributed),
          cost: money(d.cost?.perMeal),
        }),
      },
      {
        title: 'بنود الفترة حسب الحالة',
        rows: statusCounts,
        columns: [{ key: 'label', label: 'الحالة', value: (r: StatusCount) => r.label }, figure('count', 'البنود', (r: StatusCount) => r.count)],
        footer: (d: Overview) => ({ label: 'الإجمالي', count: number(statusCounts(d).reduce((sum, r) => sum + r.count, 0)) }),
      },
    ],
  },
  {
    key: 'cost',
    title: 'تكلفة الوجبة',
    metrics: (d: Overview) => [
      { label: 'تكلفة الوجبة', value: money(d.cost?.perMeal), detail: d.cost ? change(d.cost.changePercent) : undefined },
      { label: 'تكلفة الوجبة في الفترة السابقة', value: money(d.cost?.previousPerMeal) },
      { label: 'الهدف', value: money(d.cost?.target) },
      { label: 'تكلفة بنود الفترة', value: money(d.cost?.total) },
      { label: 'قيمة المواد المستهلكة', value: money(d.materials.consumedValue) },
      { label: 'مرتجعات إلى المخزن', value: number(d.materials.returns), detail: `بقيمة ${money(d.materials.returnValue)}` },
    ],
    notes: (d: Overview) =>
      d.cost
        ? ['تكلفة الوجبة محسوبة بيوم الإنتاج. أما تكلفة البنود وأجزاؤها فللبنود المخططة في الفترة.']
        : ['تفاصيل التكلفة تظهر لمن يملك صلاحية عرض التكلفة.'],
    tables: [
      {
        title: 'بنود زادت عن تقديرها',
        when: hasCost,
        empty: 'لا بنود زادت عن تقديرها.',
        rows: (d: Overview) => d.cost?.overEstimate ?? [],
        columns: [
          lineColumn,
          figure('estimated', 'المقدّرة للوجبة', (r: KitchenReportOverEstimate) => r.estimated, money),
          figure('actual', 'الفعلية للوجبة', (r: KitchenReportOverEstimate) => r.actual, money),
          figure('over', 'الزيادة', (r: KitchenReportOverEstimate) => r.overPercent, percent),
          { key: 'state', label: 'الإنتاج', value: (r: KitchenReportOverEstimate) => (r.partial ? 'إنتاج جزئي' : 'انتهى') },
        ],
      },
      {
        title: 'أجزاء التكلفة',
        when: hasCost,
        rows: (d: Overview) => d.cost?.parts ?? [],
        columns: [
          { key: 'part', label: 'الجزء', value: (r: KitchenReportCostPart) => r.labelAr },
          figure('value', 'القيمة', (r: KitchenReportCostPart) => r.value, money),
          figure('percent', 'النسبة', (r: KitchenReportCostPart) => r.percent, percent),
        ],
      },
      {
        title: 'بنود الإنتاج وتكلفتها',
        when: (d: Overview) => d.home.lineCosts !== null,
        empty: 'لا بنود إنتاج في هذه الفترة.',
        rows: (d: Overview) => d.home.lineCosts?.lines ?? [],
        columns: [
          lineColumn,
          { key: 'date', label: 'التاريخ', value: (r: KitchenHomeLineCost) => formatDateOnly(r.plannedDate), sort: (r: KitchenHomeLineCost) => r.plannedDate },
          lineStatusColumn,
          figure('servings', 'الحصص', (r: KitchenHomeLineCost) => r.servings),
          figure('materials', 'المواد', (r: KitchenHomeLineCost) => r.materials, money),
          figure('other', 'أخرى', (r: KitchenHomeLineCost) => r.other, money),
          figure('total', 'الإجمالي', (r: KitchenHomeLineCost) => r.total, money),
          figure('per', 'للوجبة', (r: KitchenHomeLineCost) => r.perServing, money),
          { key: 'note', label: 'ملاحظة', value: (r: KitchenHomeLineCost) => lines(r.partial ? 'إنتاج جزئي' : null, r.estimated ? 'تكلفة تقديرية' : null) || '—' },
        ],
        footer: (d: Overview) => {
          const c = d.home.lineCosts;
          return { line: `الإجمالي (${number(c?.lineCount)} بند)`, servings: number(c?.servings), total: money(c?.total), per: money(c?.perServing) };
        },
      },
      {
        title: 'أكثر المواد استهلاكًا',
        empty: 'لم تُستهلك مواد في هذه الفترة.',
        rows: (d: Overview) => d.materials.topConsumed,
        columns: [
          itemColumn,
          qtyColumn,
          figure('value', 'القيمة', (r: KitchenReportItem) => r.value, money),
          figure('lines', 'البنود', (r: KitchenReportItem) => r.lines),
        ],
      },
    ],
  },
  {
    key: 'received',
    title: 'من استلم الوجبات',
    metrics: (d: Overview) => [
      { label: 'وجبات صُرفت (حصص)', value: number(d.production.distributed) },
      { label: 'أذون صرف سُلّمت', value: number(d.meals.delivered) },
      { label: 'نُقلت إلى مخزن (حصص)', value: number(d.meals.movedToWarehouse) },
    ],
    tables: [
      {
        title: 'الوجبات حسب المستلم',
        empty: 'لم تُصرف وجبات في هذه الفترة.',
        rows: (d: Overview): readonly RecipientRow[] => {
          const all = recipientTotal(d);
          return d.home.distributedByRecipient.map((r) => ({ ...r, share: all > 0 ? Math.round((r.servings * 1000) / all) / 10 : null }));
        },
        columns: [
          { key: 'recipient', label: 'المستلم', value: (r: RecipientRow) => r.labelAr },
          figure('servings', 'الحصص', (r: RecipientRow) => r.servings),
          figure('share', 'النسبة', (r: RecipientRow) => r.share, percent),
        ],
        footer: (d: Overview) => ({ recipient: 'الإجمالي', servings: number(recipientTotal(d)) }),
      },
    ],
  },
  {
    key: 'waste',
    title: 'الهدر',
    // Two different values: the meals' (`meals.wastedValue`) and the materials' (`materials.wastedValue`).
    metrics: (d: Overview) => [
      { label: 'هدر الوجبات (حصص)', value: number(d.meals.wasted) },
      { label: 'قيمة هدر الوجبات', value: money(d.meals.wastedValue) },
      { label: 'هدر المواد (كمية)', value: number(d.materials.wastedQty) },
      { label: 'قيمة هدر المواد', value: money(d.materials.wastedValue) },
      { label: 'أذون شطب المواد', value: number(d.materials.writeOffs), detail: `بقيمة ${money(d.materials.writeOffValue)}` },
    ],
    tables: [],
  },
  {
    key: 'spent',
    title: 'ما صُرف من مال',
    metrics: (d: Overview): readonly ReportMetricVm[] => [
      { label: 'مشتريات استُلمت', value: money(d.purchases.receivedValue), detail: `أوامر شراء استُلم منها: ${number(d.purchases.receivedOrders)}` },
      ...(['Labour', 'Gas', 'Other'] as const).flatMap((part) => {
        const cost = costPart(d, part);
        return cost ? [{ label: cost.labelAr, value: money(cost.value) }] : [];
      }),
      ...(d.cost ? [] : [{ label: 'تكاليف أخرى', value: money(null) }]),
    ],
    notes: () => ['المشتريات بيوم استلامها في المطبخ. أما التكاليف الأخرى فللبنود المخططة في الفترة.'],
    tables: [],
  },
  {
    key: 'held',
    title: 'ما لدينا الآن',
    metrics: (d: Overview) => [
      { label: 'وجبات جاهزة (حصص)', value: number(d.meals.onHand) },
      { label: `تنتهي ${withinHours(d.meals.expiringHours)} (حصص)`, value: number(d.meals.expiring) },
      { label: 'منتهية لم تُسجّل هدرًا (حصص)', value: number(d.meals.expiredNotWrittenOff) },
      { label: 'قيمة المخزن الآن', value: money(d.materials.storeValueNow), detail: 'لحظة فتح التقرير، وليست قيمة الفترة' },
      { label: 'بنود مغلقة عليها مواد متبقية', value: number(d.materials.leftoverLines) },
    ],
    notes: (d: Overview) => [
      'أرقام هذا القسم كما هي الآن، ولا تتبع الفترة المختارة.',
      ...(new Set(d.materials.leftovers.map((l) => l.lineId)).size < d.materials.leftoverLines ? ['يُعرض أكثر المواد المتبقية كمية فقط.'] : []),
    ],
    tables: [
      {
        title: 'دفعات وجبات انتهت أو تقترب من الانتهاء',
        empty: 'لا دفعات تحتاج متابعة.',
        link: { report: 'expiry', label: 'اختر عدد الساعات في تقرير «صلاحية الوجبات»' },
        rows: (d: Overview) => d.meals.batches,
        columns: [
          {
            key: 'meal',
            label: 'الوجبة',
            value: (r: KitchenReportBatch) => r.mealNameAr ?? '—',
            record: (r: KitchenReportBatch) => (r.mealId ? { kind: 'meal', id: r.mealId } : null),
          },
          { key: 'batch', label: 'الدفعة', ltr: true, value: (r: KitchenReportBatch) => r.number, record: (r: KitchenReportBatch) => ({ kind: 'mealBatch', id: r.batchId }) },
          figure('remaining', 'المتبقي (حصص)', (r: KitchenReportBatch) => r.remaining),
          { key: 'useBy', label: 'صالحة حتى', value: (r: KitchenReportBatch) => formatInstantCairo(r.useByUtc), sort: (r: KitchenReportBatch) => timeOf(r.useByUtc) },
          { key: 'state', label: 'الحالة', value: (r: KitchenReportBatch) => (r.expired ? 'منتهية' : 'قريبة من الانتهاء'), tone: (r: KitchenReportBatch) => (r.expired ? 'danger' : 'warning') },
        ],
      },
      {
        title: 'مواد متبقية على بنود مغلقة',
        empty: 'لا مواد متبقية على بنود مغلقة.',
        rows: (d: Overview) => d.materials.leftovers,
        columns: [
          itemColumn,
          qtyColumn,
          { key: 'line', label: 'البند', ltr: true, value: (r: KitchenReportLeftover) => r.number, record: (r: KitchenReportLeftover) => ({ kind: 'kitchenLine', id: r.lineId }) },
        ],
      },
    ],
  },
  {
    key: 'stuck',
    title: 'المتأخر والمتوقف',
    metrics: (d: Overview) => [
      { label: 'بنود متأخرة عن موعدها', value: number(d.production.lateCount), detail: nowDetail },
      { label: 'بنود تنتظر المواد', value: number(d.home.linesByStatus.find((r) => r.status === 'AwaitingMaterials')?.count ?? 0), detail: 'من البنود المخططة في الفترة' },
      { label: 'أوامر شراء مفتوحة', value: number(d.purchases.open), detail: lines(nowDetail, `بانتظار التأكيد: ${number(d.purchases.drafts)}`) },
      { label: 'أذون صرف لم تُسلَّم', value: number(d.meals.openDistributions), detail: nowDetail },
    ],
    notes: (d: Overview) => [
      ...cut(d.production.late.length, d.production.lateCount, 'من البنود المتأخرة'),
      ...cut(d.purchases.orders.length, d.purchases.open, 'من أوامر الشراء المفتوحة'),
    ],
    tables: [
      {
        title: 'بنود متأخرة',
        empty: 'لا بنود متأخرة.',
        rows: (d: Overview) => d.production.late,
        columns: [
          lineColumn,
          { key: 'date', label: 'التاريخ المخطط', value: (r: KitchenReportLateLine) => formatDateOnly(r.plannedDate), sort: (r: KitchenReportLateLine) => r.plannedDate },
          lineStatusColumn,
          figure('planned', 'مخطط', (r: KitchenReportLateLine) => r.plannedServings),
          figure('produced', 'أُنتج', (r: KitchenReportLateLine) => r.producedServings),
          figure('days', 'التأخير (يوم)', (r: KitchenReportLateLine) => r.daysLate),
        ],
      },
      {
        title: 'أوامر شراء مفتوحة',
        empty: 'لا أوامر شراء مفتوحة.',
        rows: (d: Overview) => d.purchases.orders,
        columns: [
          { key: 'order', label: 'الأمر', ltr: true, value: (r: KitchenReportPurchaseOrder) => r.number, record: (r: KitchenReportPurchaseOrder) => ({ kind: 'kitchenPurchaseOrder', id: r.id }) },
          { key: 'status', label: 'الحالة', value: (r: KitchenReportPurchaseOrder) => r.statusAr },
          {
            key: 'line',
            label: 'البند',
            ltr: true,
            value: (r: KitchenReportPurchaseOrder) => r.lineNumber ?? '—',
            record: (r: KitchenReportPurchaseOrder) => (r.lineId ? { kind: 'kitchenLine', id: r.lineId } : null),
          },
          figure('days', 'مفتوح منذ (يوم)', (r: KitchenReportPurchaseOrder) => r.daysOpen),
          figure('remaining', 'قيمة المتبقي', (r: KitchenReportPurchaseOrder) => r.remainingValue, money),
        ],
      },
    ],
  },
  {
    key: 'sponsors',
    title: 'لكل كفيل',
    // By the planned date, while «أُنتج» above goes by the day of production: neither is ever a share of the other.
    notes: () => ['بنود كل كفيل المخططة في الفترة، وما أنتجته هذه البنود وتكلفتها. لا تُقارن بالمنتج في أول التقرير، فهو محسوب بيوم الإنتاج.'],
    tables: [
      {
        title: '',
        empty: 'لا بيانات كفلاء في هذه الفترة.',
        rows: (d: Overview) => d.sponsors ?? [],
        columns: [
          {
            key: 'sponsor',
            label: 'الكفيل',
            value: (r: KitchenReportSponsor) => r.supplierNameAr ?? '—',
            record: (r: KitchenReportSponsor) => ({ kind: 'supplier', id: r.supplierId }),
          },
          figure('lines', 'البنود', (r: KitchenReportSponsor) => r.lines),
          figure('produced', 'أنتجت بنوده (حصص)', (r: KitchenReportSponsor) => r.produced),
          figure('cost', 'تكلفة بنوده', (r: KitchenReportSponsor) => r.cost, money),
        ],
      },
    ],
  },
];

/**
 * «ملخص المطبخ» (association_docs#102, owner's list in #52): the eight insights of one period from the one read
 * `GET /api/kitchen/reports/overview`, as numbers and lists with no charts. Its guard is that read's, wider than the other kitchen
 * reports'. Every figure is the API's; money it leaves null shows «—». A field an older API does not send is empty, never 0.
 */
export const OVERVIEW_REPORT: KitchenReportDef = {
  key: 'overview',
  label: 'ملخص المطبخ',
  description: 'المنتج من المخطط، والتكلفة، ومن استلم، والهدر، والمصروف، والموجود الآن، والمتأخر، ونصيب كل كفيل.',
  group: 'الملخص',
  requires: ['from', 'to'],
  permission: ['Kitchen.Dashboard.View', 'Kitchen.Production.View'],
  route: 'overview',
  filters: [
    { param: 'from', label: 'من تاريخ', kind: 'date', required: true, default: () => overviewRange('last7').from },
    { param: 'to', label: 'إلى تاريخ', kind: 'date', required: true, default: () => overviewRange('last7').to },
    {
      param: 'groupBy',
      label: 'التجميع',
      kind: 'choice',
      default: () => 'day',
      options: [
        { value: 'day', label: 'كل يوم' },
        { value: 'week', label: 'كل أسبوع' },
        { value: 'month', label: 'كل شهر' },
        { value: 'year', label: 'كل سنة' },
      ],
    },
  ],
  problem: ({ from, to }) => {
    if (to < from) return 'نهاية الفترة قبل بدايتها.';
    return inclusiveDayCount(from, to) > MAX_DAYS ? 'أقصى فترة ثلاث سنوات.' : null;
  },
  period: (d: Overview) => ({ from: d.from, to: d.to }),
  sections: SECTIONS,
};
