import { Observable } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { money, number } from '@core/format/format';
import type { KitchenReportsApiService } from '@data/kitchen/kitchen-reports-api.service';
import type { KitchenSeasonReportsApiService } from '@data/kitchen/kitchen-season-reports-api.service';
import type { MealsBySponsorReportRow } from '@data/kitchen/models/kitchen-season-report.model';
import type {
  ConsumptionReportRow,
  KitchenReportPage,
  KitchenStockReportRow,
  MaterialReturnReportRow,
  MaterialWasteReportRow,
  MealDistributionReportRow,
  MealWasteReportRow,
  PlannedVsProducedReportRow,
  ProductionCostReportRow,
  RequestFulfilmentReportRow,
} from '@data/kitchen/models/kitchen-report.model';
import {
  hasMoney,
  type ExtrasReportFilters,
  type ExtrasReportPage,
  type ExtrasReportRow,
} from '@data/kitchen/models/production-extra.model';
import type { ProductionExtrasApiService } from '@data/kitchen/production-extras-api.service';
import type { ReferenceStore } from '@data/reference/reference-store';
import { enumLabel } from '@util/enum-labels';
import { distributionModeLabel } from '../distributions/list/distributions-list';
import { mealWasteReasonLabel } from '../meal-batches/drawer/meal-batch-drawer';
import { writeOffReasonLabel } from '../write-offs/list/write-offs-list';
import { docStatusPill } from '@ui/status-flow/status-flow';

export interface KitchenReportCtx {
  readonly referenceStore: ReferenceStore;
}

export type KitchenReportFilterKind = 'kitchen' | 'product' | 'meal' | 'beneficiary' | 'date' | 'mealDistributionMode' | 'extraReason' | 'extraCharge';

export interface KitchenReportFilterDef {
  readonly param: string;
  readonly label: string;
  readonly kind: KitchenReportFilterKind;
}

export interface KitchenReportColumnDef<TRow> {
  readonly key: string;
  readonly label: string;
  /** Method-shorthand signature (bivariant parameter checking) — see `ReportColumnDef`'s own
   * identical doc comment in the Inventory registry for why this isn't a property-typed function. */
  value(row: TRow, ctx: KitchenReportCtx): string;
  /** M9 F11 — see `ReportColumnDef.csvValue`'s own identical doc comment (Inventory side). */
  csvValue?(row: TRow, ctx: KitchenReportCtx): string | number | null;
}

/** `TRow` erased at the array level — see `INVENTORY_REPORTS`'s own identical doc comment for why. */
export interface KitchenReportDef {
  readonly key: string;
  readonly label: string;
  readonly description: string;
  /** UIA-R [W5]: the params the report does not run without (none in kitchen — every filter is optional). */
  readonly requires: readonly string[];
  /** UIA-R: «طباعة» is offered (default true). */
  readonly printable?: boolean;
  readonly filters: readonly KitchenReportFilterDef[];
  readonly columns: readonly KitchenReportColumnDef<unknown>[];
  /** `seasonApi`: W6 (SE-W) — the reports under `/api/kitchen/reports/*` (e.g. «الوجبات حسب الراعي») live on
   * `KitchenSeasonReportsApiService`; the older `/api/kitchen-reports/*` ones ignore it. */
  fetch(
    api: KitchenReportsApiService,
    params: Record<string, unknown>,
    seasonApi: KitchenSeasonReportsApiService,
    extrasApi: ProductionExtrasApiService,
  ): Observable<KitchenReportPage<unknown>>;
  /** KXW-4 (W13): the server's own CSV (`format=csv`, its Arabic labels) through `core/http/download.ts`, instead of
   * building one from the rows on the client. */
  serverCsv?(extrasApi: ProductionExtrasApiService, params: Record<string, unknown>): Promise<void>;
  /** A one-line total under the filters (the page's whole filter, not one page). */
  summary?(page: KitchenReportPage<unknown>): string | null;
}

function productName(ctx: KitchenReportCtx, id: string): string {
  return ctx.referenceStore.products().get(id)?.nameAr ?? id;
}
function kitchenName(ctx: KitchenReportCtx, id: string): string {
  return ctx.referenceStore.kitchens().get(id)?.nameAr ?? id;
}
function mealName(ctx: KitchenReportCtx, id: string): string {
  return ctx.referenceStore.meals().get(id)?.nameAr ?? id;
}
function beneficiaryName(ctx: KitchenReportCtx, id: string | null): string {
  return id ? (ctx.referenceStore.beneficiaries().get(id)?.fullNameAr ?? id) : '—';
}
function employeeName(ctx: KitchenReportCtx, id: string | null): string {
  return id ? (ctx.referenceStore.employeeNames().get(id)?.fullNameAr ?? id) : 'آلي (النظام)';
}
function batchNumberLabel(v: string | null): string {
  return !v || v === '(none)' ? 'بدون دفعة' : v;
}

/** K10 — read verbatim from `Kitchen.Contracts/Reports/ReportContracts.cs` and
 * `Kitchen.Infrastructure/Endpoints/ReportEndpoints.cs`. */
/** KXW-4: the extras report's totals line. */
export function extrasReportSummary(p: ExtrasReportPage): string {
  const value = hasMoney(p.totalValue) ? ` · القيمة ${money(p.totalValue)}` : '';
  return `${number(p.totalExtras)} مادة إضافية · الكمية ${number(p.totalQuantity)}${value}`;
}

export const KITCHEN_REPORTS: readonly KitchenReportDef[] = [
  {
    key: 'stock',
    label: 'مخزون المطبخ',
    description: 'رصيد كل مطبخ من المواد الخام حاليًا.',
    requires: [],
    filters: [
      { param: 'kitchenId', label: 'المطبخ', kind: 'kitchen' },
      { param: 'productId', label: 'الصنف', kind: 'product' },
    ],
    columns: [
      { key: 'kitchen', label: 'المطبخ', value: (r: KitchenStockReportRow, c) => kitchenName(c, r.kitchenId) },
      { key: 'product', label: 'الصنف', value: (r: KitchenStockReportRow, c) => productName(c, r.productId) },
      { key: 'batchNumber', label: 'رقم الدفعة', value: (r: KitchenStockReportRow) => batchNumberLabel(r.batchNumber) },
      { key: 'expiryDate', label: 'تاريخ الانتهاء', value: (r: KitchenStockReportRow) => formatDateOnly(r.expiryDate) },
      { key: 'quantity', label: 'الكمية', value: (r: KitchenStockReportRow) => number(r.quantity), csvValue: (r: KitchenStockReportRow) => r.quantity },
      { key: 'isExpired', label: 'منتهية؟', value: (r: KitchenStockReportRow) => (r.isExpired ? 'نعم' : '—') },
    ],
    fetch: (api, p) => api.stock(p),
  },
  {
    key: 'consumption',
    label: 'استهلاك المواد',
    description: 'إجمالي ما استُهلك من كل صنف عبر أوامر الإنتاج.',
    requires: [],
    filters: [
      { param: 'kitchenId', label: 'المطبخ', kind: 'kitchen' },
      { param: 'productId', label: 'الصنف', kind: 'product' },
      { param: 'fromDate', label: 'من تاريخ', kind: 'date' },
      { param: 'toDate', label: 'إلى تاريخ', kind: 'date' },
    ],
    columns: [
      { key: 'kitchen', label: 'المطبخ', value: (r: ConsumptionReportRow, c) => kitchenName(c, r.kitchenId) },
      { key: 'product', label: 'الصنف', value: (r: ConsumptionReportRow, c) => productName(c, r.productId) },
      { key: 'total', label: 'إجمالي المستهلك', value: (r: ConsumptionReportRow) => number(r.totalConsumed), csvValue: (r: ConsumptionReportRow) => r.totalConsumed },
    ],
    fetch: (api, p) => api.consumption(p),
  },
  {
    key: 'production-cost',
    label: 'تكلفة الإنتاج',
    description: 'تكلفة كل أمر إنتاج تم تنفيذه.',
    requires: [],
    filters: [
      { param: 'kitchenId', label: 'المطبخ', kind: 'kitchen' },
      { param: 'mealId', label: 'الوجبة', kind: 'meal' },
      { param: 'fromDate', label: 'من تاريخ', kind: 'date' },
      { param: 'toDate', label: 'إلى تاريخ', kind: 'date' },
    ],
    columns: [
      { key: 'number', label: 'الرقم', value: (r: ProductionCostReportRow) => r.number },
      { key: 'kitchen', label: 'المطبخ', value: (r: ProductionCostReportRow, c) => kitchenName(c, r.kitchenId) },
      { key: 'meal', label: 'الوجبة', value: (r: ProductionCostReportRow, c) => mealName(c, r.mealId) },
      { key: 'date', label: 'تاريخ الإنتاج', value: (r: ProductionCostReportRow) => formatDateOnly(r.productionDate) },
      { key: 'servings', label: 'الحصص', value: (r: ProductionCostReportRow) => String(r.servings) },
      { key: 'totalCost', label: 'إجمالي التكلفة', value: (r: ProductionCostReportRow) => money(r.totalCost), csvValue: (r: ProductionCostReportRow) => r.totalCost },
      { key: 'valuedQty', label: 'كمية مُقيَّمة', value: (r: ProductionCostReportRow) => number(r.valuedQty), csvValue: (r: ProductionCostReportRow) => r.valuedQty },
    ],
    fetch: (api, p) => api.productionCost(p),
  },
  {
    key: 'meal-distributions',
    label: 'صرف الوجبات',
    description: 'كل سطر صرف وجبات — جماعي أو لمستفيد محدد.',
    requires: [],
    filters: [
      { param: 'kitchenId', label: 'المطبخ', kind: 'kitchen' },
      { param: 'beneficiaryId', label: 'المستفيد', kind: 'beneficiary' },
      { param: 'mode', label: 'النوع', kind: 'mealDistributionMode' },
      { param: 'fromDate', label: 'من تاريخ', kind: 'date' },
      { param: 'toDate', label: 'إلى تاريخ', kind: 'date' },
    ],
    columns: [
      { key: 'number', label: 'الرقم', value: (r: MealDistributionReportRow) => r.number },
      { key: 'kitchen', label: 'المطبخ', value: (r: MealDistributionReportRow, c) => kitchenName(c, r.kitchenId) },
      { key: 'date', label: 'التاريخ', value: (r: MealDistributionReportRow) => formatDateOnly(r.date) },
      { key: 'mode', label: 'النوع', value: (r: MealDistributionReportRow) => distributionModeLabel(r.mode) },
      { key: 'meal', label: 'الوجبة', value: (r: MealDistributionReportRow, c) => mealName(c, r.mealId) },
      { key: 'qty', label: 'الكمية', value: (r: MealDistributionReportRow) => String(r.qty) },
      { key: 'beneficiary', label: 'المستفيد', value: (r: MealDistributionReportRow, c) => beneficiaryName(c, r.beneficiaryId) },
    ],
    fetch: (api, p) => api.mealDistributions(p),
  },
  {
    key: 'material-waste',
    label: 'إتلاف المواد',
    description: 'كل إذن إتلاف مواد خام.',
    requires: [],
    filters: [
      { param: 'kitchenId', label: 'المطبخ', kind: 'kitchen' },
      { param: 'fromDate', label: 'من تاريخ', kind: 'date' },
      { param: 'toDate', label: 'إلى تاريخ', kind: 'date' },
    ],
    columns: [
      { key: 'number', label: 'الرقم', value: (r: MaterialWasteReportRow) => r.number },
      { key: 'kitchen', label: 'المطبخ', value: (r: MaterialWasteReportRow, c) => kitchenName(c, r.kitchenId) },
      { key: 'product', label: 'الصنف', value: (r: MaterialWasteReportRow, c) => productName(c, r.productId) },
      { key: 'quantity', label: 'الكمية', value: (r: MaterialWasteReportRow) => number(r.quantity), csvValue: (r: MaterialWasteReportRow) => r.quantity },
      { key: 'reason', label: 'السبب', value: (r: MaterialWasteReportRow) => writeOffReasonLabel(r.reason) },
    ],
    fetch: (api, p) => api.materialWaste(p),
  },
  {
    key: 'meal-waste',
    label: 'هدر الوجبات',
    description: 'كل تسجيل هدر وجبات جاهزة.',
    requires: [],
    filters: [
      { param: 'kitchenId', label: 'المطبخ', kind: 'kitchen' },
      { param: 'fromDate', label: 'من تاريخ', kind: 'date' },
      { param: 'toDate', label: 'إلى تاريخ', kind: 'date' },
    ],
    columns: [
      { key: 'number', label: 'الرقم', value: (r: MealWasteReportRow) => r.number },
      { key: 'kitchen', label: 'المطبخ', value: (r: MealWasteReportRow, c) => kitchenName(c, r.kitchenId) },
      { key: 'quantity', label: 'الكمية', value: (r: MealWasteReportRow) => number(r.quantity), csvValue: (r: MealWasteReportRow) => r.quantity },
      { key: 'reason', label: 'السبب', value: (r: MealWasteReportRow) => mealWasteReasonLabel(r.reason) },
      { key: 'employee', label: 'بواسطة', value: (r: MealWasteReportRow, c) => employeeName(c, r.employeeId) },
    ],
    fetch: (api, p) => api.mealWaste(p),
  },
  {
    key: 'request-fulfilment',
    label: 'تلبية طلبات المواد',
    description: 'كل سطر طلب مواد — المطلوب مقابل المصروف فعليًا.',
    requires: [],
    filters: [
      { param: 'kitchenId', label: 'المطبخ', kind: 'kitchen' },
      { param: 'fromDate', label: 'من تاريخ', kind: 'date' },
      { param: 'toDate', label: 'إلى تاريخ', kind: 'date' },
    ],
    columns: [
      { key: 'number', label: 'الرقم', value: (r: RequestFulfilmentReportRow) => r.number },
      { key: 'kitchen', label: 'المطبخ', value: (r: RequestFulfilmentReportRow, c) => kitchenName(c, r.kitchenId) },
      { key: 'product', label: 'الصنف', value: (r: RequestFulfilmentReportRow, c) => productName(c, r.productId) },
      { key: 'requested', label: 'المطلوب', value: (r: RequestFulfilmentReportRow) => number(r.requestedQty), csvValue: (r: RequestFulfilmentReportRow) => r.requestedQty },
      { key: 'issued', label: 'المصروف', value: (r: RequestFulfilmentReportRow) => number(r.issuedQty), csvValue: (r: RequestFulfilmentReportRow) => r.issuedQty },
      { key: 'status', label: 'الحالة', value: (r: RequestFulfilmentReportRow) => docStatusPill(r.status).label },
    ],
    fetch: (api, p) => api.requestFulfilment(p),
  },
  {
    key: 'planned-vs-produced',
    label: 'المخطط مقابل المُنتَج',
    description: 'كل بند خطة إنتاج مقابل أمر الإنتاج الذي وُلِّد منه، إن وُجد.',
    requires: [],
    filters: [{ param: 'kitchenId', label: 'المطبخ', kind: 'kitchen' }],
    columns: [
      { key: 'plan', label: 'رقم الخطة', value: (r: PlannedVsProducedReportRow) => r.planNumber },
      { key: 'meal', label: 'الوجبة', value: (r: PlannedVsProducedReportRow, c) => mealName(c, r.mealId) },
      { key: 'planned', label: 'الحصص المخططة', value: (r: PlannedVsProducedReportRow) => String(r.plannedServings) },
      { key: 'actual', label: 'الحصص الفعلية', value: (r: PlannedVsProducedReportRow) => (r.actualServings ?? '—') + '' },
      { key: 'produced', label: 'الكمية المُنتَجة', value: (r: PlannedVsProducedReportRow) => number(r.producedQty), csvValue: (r: PlannedVsProducedReportRow) => r.producedQty },
      { key: 'orderStatus', label: 'حالة الأمر', value: (r: PlannedVsProducedReportRow) => (r.orderStatus ? docStatusPill(r.orderStatus).label : 'لم يُولَّد بعد') },
    ],
    fetch: (api, p) => api.plannedVsProduced(p),
  },
  {
    key: 'material-returns',
    label: 'مرتجعات المواد',
    description: 'كل مرتجع مواد من مطبخ إلى المخزن.',
    requires: [],
    filters: [
      { param: 'kitchenId', label: 'المطبخ', kind: 'kitchen' },
      { param: 'fromDate', label: 'من تاريخ', kind: 'date' },
      { param: 'toDate', label: 'إلى تاريخ', kind: 'date' },
    ],
    columns: [
      { key: 'number', label: 'الرقم', value: (r: MaterialReturnReportRow) => r.number },
      { key: 'kitchen', label: 'المطبخ', value: (r: MaterialReturnReportRow, c) => kitchenName(c, r.kitchenId) },
      { key: 'product', label: 'الصنف', value: (r: MaterialReturnReportRow, c) => productName(c, r.productId) },
      { key: 'quantity', label: 'الكمية', value: (r: MaterialReturnReportRow) => number(r.quantity), csvValue: (r: MaterialReturnReportRow) => r.quantity },
      { key: 'status', label: 'الحالة', value: (r: MaterialReturnReportRow) => docStatusPill(r.status).label },
    ],
    fetch: (api, p) => api.materialReturns(p),
  },
  {
    // W6 (SE-W, KS-A2 P3): `GET /api/kitchen/reports/meals-by-sponsor` — its date params are `from` / `to`.
    key: 'meals-by-sponsor',
    label: 'الوجبات حسب الراعي',
    description: 'أوامر الإنتاج المنفذة وحصصها لكل راعٍ — المنتج والمصروف والهدر.',
    requires: [],
    filters: [
      { param: 'kitchenId', label: 'المطبخ', kind: 'kitchen' },
      { param: 'from', label: 'من تاريخ', kind: 'date' },
      { param: 'to', label: 'إلى تاريخ', kind: 'date' },
    ],
    columns: [
      { key: 'sponsor', label: 'الراعي', value: (r: MealsBySponsorReportRow) => r.sponsorNameAr },
      { key: 'orders', label: 'أوامر منفذة', value: (r: MealsBySponsorReportRow) => number(r.ordersProduced), csvValue: (r: MealsBySponsorReportRow) => r.ordersProduced },
      { key: 'produced', label: 'حصص منتجة', value: (r: MealsBySponsorReportRow) => number(r.servingsProduced), csvValue: (r: MealsBySponsorReportRow) => r.servingsProduced },
      { key: 'distributed', label: 'حصص مصروفة', value: (r: MealsBySponsorReportRow) => number(r.servingsDistributed), csvValue: (r: MealsBySponsorReportRow) => r.servingsDistributed },
      { key: 'wasted', label: 'حصص مهدرة', value: (r: MealsBySponsorReportRow) => number(r.servingsWasted), csvValue: (r: MealsBySponsorReportRow) => r.servingsWasted },
    ],
    fetch: (_api, p, seasonApi) =>
      seasonApi.mealsBySponsor({
        kitchenId: p['kitchenId'] as string | undefined,
        from: p['from'] as string | undefined,
        to: p['to'] as string | undefined,
        page: p['page'] as number | undefined,
        pageSize: p['pageSize'] as number | undefined,
        export: p['export'] as boolean | undefined,
      }),
  },
  {
    // KXW-4 (FR-017, W13): `/api/kitchen-reports/extras` — 0-based pages, totals over the whole filter, the server's CSV.
    key: 'extras',
    label: 'المواد الإضافية',
    description: 'المواد التي طُلبت فوق الوصفة لكل وجبة ومادة وسبب، مع ما تكرّر بما يكفي لاقتراح تحديث الوصفة.',
    requires: [],
    filters: [
      { param: 'kitchenId', label: 'المطبخ', kind: 'kitchen' },
      { param: 'mealId', label: 'الوجبة', kind: 'meal' },
      { param: 'reason', label: 'السبب', kind: 'extraReason' },
      { param: 'charge', label: 'على حساب', kind: 'extraCharge' },
      { param: 'fromDate', label: 'من تاريخ', kind: 'date' },
      { param: 'toDate', label: 'إلى تاريخ', kind: 'date' },
    ],
    columns: [
      { key: 'meal', label: 'الوجبة', value: (r: ExtrasReportRow) => r.mealNameAr },
      { key: 'product', label: 'المادة', value: (r: ExtrasReportRow) => r.productNameAr },
      { key: 'reason', label: 'السبب', value: (r: ExtrasReportRow) => enumLabel('extraReason', r.reason) },
      { key: 'charge', label: 'على حساب', value: (r: ExtrasReportRow) => enumLabel('extraCharge', r.charge) },
      { key: 'extras', label: 'عدد المرات', value: (r: ExtrasReportRow) => number(r.extras) },
      { key: 'quantity', label: 'الكمية', value: (r: ExtrasReportRow) => `${number(r.quantity)}${r.unitNameAr ? ` ${r.unitNameAr}` : ''}` },
      { key: 'value', label: 'القيمة', value: (r: ExtrasReportRow) => (hasMoney(r.value) ? money(r.value) : '—') },
      { key: 'afterClose', label: 'استُلم بعد الإغلاق', value: (r: ExtrasReportRow) => number(r.receivedAfterClose) },
      { key: 'closedShort', label: 'أُغلق الشراء ناقصًا', value: (r: ExtrasReportRow) => number(r.closedShort) },
      { key: 'purchaseCancelled', label: 'أُلغي الشراء', value: (r: ExtrasReportRow) => number(r.purchaseCancelled) },
      { key: 'suggest', label: 'اقتراح', value: (r: ExtrasReportRow) => (r.suggestRecipeUpdate ? 'اقتراح تحديث الوصفة' : '—') },
    ],
    fetch: (_api, p, _season, extrasApi) => {
      const { page, pageSize, ...filters } = p as Record<string, unknown> & { page?: number; pageSize?: number };
      return extrasApi.report(filters as ExtrasReportFilters, page ?? 0, pageSize ?? 50);
    },
    serverCsv: (extrasApi, p) => {
      const filters: Record<string, unknown> = { ...p };
      for (const k of ['page', 'pageSize', 'export']) delete filters[k];
      return extrasApi.exportCsv(filters as ExtrasReportFilters);
    },
    summary: (page) => extrasReportSummary(page as ExtrasReportPage),
  },
];

export function findKitchenReport(key: string): KitchenReportDef | undefined {
  return KITCHEN_REPORTS.find((r) => r.key === key);
}
