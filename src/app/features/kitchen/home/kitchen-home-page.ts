import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PURCHASE_ORDER_WINDOW } from '@core/kitchen/purchase-order-window';
import { canOpen } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenHomeApiService, type KitchenHomeGroupBy } from '@data/kitchen/kitchen-home-api';
import type { KitchenDecision, KitchenHomeInsight, KitchenHomeKpi, KitchenHomeLineCost } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsBarPair, type BarPairPoint } from '@ui/chart/bar-pair';
import type { ChartFormat, ChartSeries, ChartTone } from '@ui/chart/chart';
import { AmsDonut, type DonutSlice } from '@ui/chart/donut';
import { AmsLineChart, type LinePoint } from '@ui/chart/line-chart';
import { AmsStackedBar, type StackedSegment } from '@ui/chart/stacked-bar';
import { AmsTrend } from '@ui/chart/trend';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsFlowStrip, type FlowStage } from '@ui/flow-strip/flow-strip';
import { AmsPill } from '@ui/pill/pill';
import { AmsSegmented, type SegmentOption } from '@ui/segmented/segmented';
import { enumLabel } from '@util/enum-labels';
import {
  addDays,
  cairoHour,
  formatDateOnly,
  formatDayMonth,
  formatInstantCairo,
  formatMonth,
  inclusiveDayCount,
  monthStartCairo,
  todayCairo,
} from '@util/date';
import { safeRxResource } from '@util/safe-resource';
import { readJson, writeJson } from '@util/safe-storage';
import { ToastBus } from '@util/toast-bus';
import { ProductionLinePage } from '../lines/production-line-page';
import { KitchenRecordWindow } from '../shared/kitchen-record-window';

/** A link the page can follow: a route and its query, or null when the caller can't open it. */
interface Target {
  readonly path: string;
  readonly query: Record<string, string> | null;
}

/** One button on a decision card. */
interface DecisionButton {
  readonly id: string;
  readonly label: string;
  readonly primary: boolean;
}

/** A KPI tile: the figure, its comparison and which way is good. */
interface HomeTile {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly change: number | null;
  readonly goodWhen: 'up' | 'down';
  readonly against: string;
  readonly detail: string | null;
  readonly tone: 'warn' | 'danger' | null;
}

/** A quick action in the header. */
interface QuickAction {
  readonly key: string;
  readonly label: string;
  readonly target: Target;
}

type PeriodPreset = 'last7' | 'last30' | 'thisMonth' | 'custom';

/** The API's own limit (`KitchenHomePeriod.MaxDays`): a period of up to three years. */
export const HOME_MAX_DAYS = 1096;

const ACTION_LABELS: Record<string, string> = {
  distribute: 'صرف',
  waste: 'هدر',
  buy: 'شراء المواد',
  openLine: 'فتح البند',
  finish: 'إنهاء الإنتاج',
  returnLeftover: 'إرجاع للمخزن',
  receive: 'استلام',
  openPurchaseOrder: 'فتح أمر الشراء',
  remind: 'نسخ تذكير',
};

/** The line statuses on the stacked bar, in the order a line moves (labels from `kitchenLineStatus`). */
const LINE_STATUS_TONES: readonly { status: string; tone: ChartTone }[] = [
  { status: 'Draft', tone: 'neutral' },
  { status: 'AwaitingMaterials', tone: 'warning' },
  { status: 'Ready', tone: 'info' },
  { status: 'InProduction', tone: 'accent' },
  { status: 'PartiallyProduced', tone: 'planned' },
  { status: 'Produced', tone: 'success' },
  { status: 'ClosedShort', tone: 'danger' },
];

const RECIPIENT_TONES: Record<string, ChartTone> = {
  Beneficiaries: 'produced',
  Bulk: 'planned',
  Sponsor: 'accent',
  Other: 'neutral',
};

const POSTPONE_PREFIX = 'ams.kitchen.home.postponed.';
const NARROW_DECISIONS = 3;
const LINE_COST_ROWS = 8;

/** The period a preset names, as of today (Cairo). */
export function presetRange(preset: Exclude<PeriodPreset, 'custom'>, today: string): { from: string; to: string } {
  switch (preset) {
    case 'last7':
      return { from: addDays(today, -6), to: today };
    case 'last30':
      return { from: addDays(today, -29), to: today };
    case 'thisMonth':
      return { from: monthStartCairo(), to: today };
  }
}

/**
 * KL (the kitchen dashboard rebuild, owner answers 2026-12-05): «اللوحة» — the kitchen's home over a period the user picks
 * (7 / 30 days, this month or from–to up to three years), its charts grouped by day, week, month or year. Two reads
 * (`GET /api/kitchen/home`, `GET /api/kitchen/decisions`), no warehouse filter: today's and the period's figures, up to
 * three notes, the period's series, the cost per serving against its target, the lines by status, the production lines
 * with their cost and the total, the ready meals with the expiry warnings, the meals by recipient (a ring with its legend)
 * and «بانتظار قرارك». Money is «—» when the API sends null (no `Kitchen.Costing.View`).
 */
@Component({
  selector: 'app-kitchen-home-page',
  imports: [
    RouterLink,
    AmsBarPair,
    AmsButton,
    AmsCard,
    AmsDateRange,
    AmsDonut,
    AmsEmpty,
    AmsFlowStrip,
    AmsLineChart,
    AmsPill,
    AmsSegmented,
    AmsStackedBar,
    AmsTrend,
    KitchenRecordWindow,
    ProductionLinePage,
  ],
  templateUrl: './kitchen-home-page.html',
  styleUrl: './kitchen-home-page.scss',
})
export class KitchenHomePage {
  private readonly api = inject(KitchenHomeApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastBus);
  private readonly poWindow = inject(PURCHASE_ORDER_WINDOW);

  protected readonly number = number;
  protected readonly money = money;
  protected readonly formatDate = formatDateOnly;
  protected readonly formatInstant = formatInstantCairo;
  protected readonly moneyFormat: ChartFormat = (v) => money(v);
  protected readonly numberFormat: ChartFormat = (v) => number(v);

  private readonly has = (p: string) => this.permissions.has(p);

  protected readonly today = todayCairo();

  // ─── the period ──────────────────────────────────────────────────────────────────────────
  protected readonly preset = signal<PeriodPreset>('last7');
  protected readonly from = signal(addDays(this.today, -6));
  protected readonly to = signal(this.today);
  protected readonly groupBy = signal<KitchenHomeGroupBy>('day');

  protected readonly presetOptions: readonly SegmentOption[] = [
    { value: 'last7', label: '7 أيام' },
    { value: 'last30', label: '30 يومًا' },
    { value: 'thisMonth', label: 'هذا الشهر' },
    { value: 'custom', label: 'فترة مخصصة' },
  ];
  protected readonly groupOptions: readonly SegmentOption[] = [
    { value: 'day', label: 'يوم' },
    { value: 'week', label: 'أسبوع' },
    { value: 'month', label: 'شهر' },
    { value: 'year', label: 'سنة' },
  ];

  protected pickPreset(value: string): void {
    const p = value as PeriodPreset;
    this.preset.set(p);
    if (p === 'custom') return;
    const r = presetRange(p, this.today);
    this.from.set(r.from);
    this.to.set(r.to);
    this.groupBy.set(p === 'last7' ? 'day' : 'week');
  }
  protected pickGroup(value: string): void {
    this.groupBy.set(value as KitchenHomeGroupBy);
  }
  protected pickFrom(value: string): void {
    this.from.set(value);
  }
  protected pickTo(value: string): void {
    this.to.set(value);
  }

  /** Why the custom period can't be read, or null. */
  protected readonly periodProblem = computed(() => {
    const f = this.from();
    const t = this.to();
    if (!f || !t) return 'اختر بداية الفترة ونهايتها.';
    if (t < f) return 'نهاية الفترة قبل بدايتها.';
    if (inclusiveDayCount(f, t) > HOME_MAX_DAYS) return 'أقصى فترة ثلاث سنوات.';
    return null;
  });

  protected readonly home = safeRxResource({
    params: () => (this.periodProblem() ? undefined : { from: this.from(), to: this.to(), groupBy: this.groupBy() }),
    stream: ({ params }) => this.api.home(params.from, params.to, params.groupBy),
  });
  protected readonly decisionsRead = safeRxResource({ params: () => true, stream: () => this.api.decisions() });

  protected readonly data = computed(() => (this.home.hasValue() ? (this.home.value() ?? null) : null));
  protected readonly errorText = computed(() => {
    const e = this.home.error();
    return e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر تحميل لوحة المطبخ.';
  });
  protected readonly decisionsError = computed(() => {
    const e = this.decisionsRead.error();
    if (!e) return null;
    return e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر تحميل القرارات.';
  });

  // ─── header ──────────────────────────────────────────────────────────────────────────────
  protected readonly greeting = computed(() => (cairoHour() < 12 ? 'صباح الخير' : 'مساء الخير'));
  protected readonly periodLabel = computed(() => `${formatDateOnly(this.from())} – ${formatDateOnly(this.to())}`);

  protected readonly quickActions = computed<readonly QuickAction[]>(() => {
    const items: { key: string; label: string; path: string; tab: string; extra?: Record<string, string>; perm?: string }[] = [
      { key: 'line', label: 'بند إنتاج', path: '/kitchen/production', tab: 'lines', extra: { new: '1' }, perm: KitchenPermissions.Production.Create },
      { key: 'board', label: 'اللوحة التشغيلية', path: '/kitchen', tab: 'board' },
      { key: 'distribute', label: 'صرف وجبات', path: '/kitchen/meals', tab: 'distributions', extra: { new: '1' }, perm: KitchenPermissions.MealDistributions.Create },
      { key: 'waste', label: 'هدر وجبات', path: '/kitchen/meals', tab: 'waste', extra: { new: '1' }, perm: KitchenPermissions.MealWaste.Create },
      { key: 'store', label: 'مخزن المطبخ', path: '/kitchen/supply', tab: 'store' },
    ];
    return items
      .filter((i) => (!i.perm || this.has(i.perm)) && canOpen(i.path, this.has, i.tab))
      .map((i) => ({ key: i.key, label: i.label, target: { path: i.path, query: { tab: i.tab, ...(i.extra ?? {}) } } }));
  });

  /** KLF M2: the day tiles are the period's last day - «اليوم» only when the period ends today. */
  protected readonly dayWord = computed(() => (this.to() === this.today ? 'اليوم' : 'في آخر يوم من الفترة'));

  // ─── KPIs ────────────────────────────────────────────────────────────────────────────────
  protected readonly tiles = computed<readonly HomeTile[]>(() => {
    const h = this.data();
    if (!h) return [];
    const k = h.kpis;
    const weekAgo = 'عن نفس اليوم الأسبوع الماضي';
    const day = this.dayWord();
    const prev = 'عن الفترة السابقة';
    const tile = (key: string, label: string, kpi: KitchenHomeKpi, against: string): HomeTile => ({
      key,
      label,
      value: number(kpi.value),
      change: kpi.changePercent,
      goodWhen: 'up',
      against,
      detail: null,
      tone: null,
    });
    const r = h.readyMeals;
    return [
      tile('plannedToday', `مطلوب ${day} (حصص)`, k.plannedToday, weekAgo),
      tile('producedToday', `أُنتج ${day} (حصص)`, k.producedToday, weekAgo),
      tile('distributedToday', `صُرف ${day} (حصص)`, k.distributedToday, weekAgo),
      tile('plannedPeriod', 'مطلوب في الفترة', k.plannedInPeriod, prev),
      tile('producedPeriod', 'أُنتج في الفترة', k.producedInPeriod, prev),
      tile('distributedPeriod', 'صُرف في الفترة', k.distributedInPeriod, prev),
      {
        key: 'cost',
        label: 'تكلفة الحصة في الفترة',
        value: money(k.costPerServing?.value ?? null),
        change: k.costPerServing?.changePercent ?? null,
        goodWhen: 'down',
        against: prev,
        detail: h.mealCostTarget !== null && this.canCost() ? `الهدف ${money(h.mealCostTarget)}` : null,
        tone: k.costPerServing && h.mealCostTarget !== null && k.costPerServing.value > h.mealCostTarget ? 'warn' : null,
      },
      {
        key: 'onHand',
        label: 'وجبات جاهزة (حصص)',
        value: number(r.servingsOnHand),
        change: null,
        goodWhen: 'up',
        against: '',
        detail: r.batchesExpiring > 0 ? `${number(r.batchesExpiring)} دفعة تنتهي خلال 24 ساعة` : null,
        tone: r.batchesExpiring > 0 ? 'warn' : null,
      },
    ];
  });

  // ─── insights ────────────────────────────────────────────────────────────────────────────
  protected readonly insights = computed(() => (this.data()?.insights ?? []).slice(0, 3));

  protected insightTarget(i: KitchenHomeInsight): Target | null {
    switch (i.action) {
      case 'lines':
        return this.target('/kitchen/production', 'lines');
      case 'meals':
        return this.target('/kitchen/meals', 'batches');
      case 'costs':
        return canOpen('/reports', this.has, 'kitchen') ? { path: '/reports', query: { m: 'kitchen', r: 'cost-per-serving' } } : null;
      default:
        return null;
    }
  }

  protected severityVariant(s: string): 'danger' | 'warning' | 'success' | 'info' {
    return s === 'Danger' ? 'danger' : s === 'Warning' ? 'warning' : s === 'Good' ? 'success' : 'info';
  }
  protected severityLabel(s: string): string {
    return s === 'Danger' ? 'عاجل' : s === 'Warning' ? 'تنبيه' : s === 'Good' ? 'جيد' : 'للعلم';
  }

  // ─── charts ──────────────────────────────────────────────────────────────────────────────
  protected readonly seriesDef: readonly ChartSeries[] = [
    { key: 'planned', label: 'مطلوب', tone: 'planned' },
    { key: 'produced', label: 'أُنتج', tone: 'produced' },
    { key: 'distributed', label: 'صُرف', tone: 'distributed' },
  ];

  private bucketLabel(from: string): string {
    switch (this.data()?.groupBy ?? this.groupBy()) {
      case 'month':
        return formatMonth(from);
      case 'year':
        return from.slice(0, 4);
      default:
        return formatDayMonth(from);
    }
  }

  protected readonly seriesPoints = computed<readonly BarPairPoint[]>(() =>
    (this.data()?.series ?? []).map((b) => ({ key: b.from, label: this.bucketLabel(b.from), values: [b.planned, b.produced, b.distributed] })),
  );
  protected readonly seriesHeading = computed(() => {
    switch (this.data()?.groupBy ?? this.groupBy()) {
      case 'week':
        return 'الحصص لكل أسبوع';
      case 'month':
        return 'الحصص لكل شهر';
      case 'year':
        return 'الحصص لكل سنة';
      default:
        return 'الحصص لكل يوم';
    }
  });

  protected readonly lineSegments = computed<readonly StackedSegment[]>(() => {
    const rows = this.data()?.linesByStatus ?? [];
    const known = new Set(LINE_STATUS_TONES.map((s) => s.status));
    const segs: StackedSegment[] = LINE_STATUS_TONES.map((s) => ({
      key: s.status,
      label: enumLabel('kitchenLineStatus', s.status),
      value: rows.find((r) => r.status === s.status)?.count ?? 0,
      tone: s.tone,
    }));
    const other = rows.filter((r) => !known.has(r.status) && r.status !== 'Cancelled').reduce((sum, r) => sum + r.count, 0);
    if (other > 0) segs.push({ key: 'other', label: 'أخرى', value: other, tone: 'neutral' });
    return segs.filter((s) => s.value > 0);
  });
  protected readonly linesLink = computed(() => this.target('/kitchen/production', 'lines'));

  protected readonly costPoints = computed<readonly LinePoint[]>(() =>
    (this.data()?.series ?? []).map((b) => ({ key: b.from, label: this.bucketLabel(b.from), value: b.costPerServing })),
  );
  protected readonly hasCost = computed(() => this.costPoints().some((p) => p.value !== null));

  protected readonly recipients = computed<readonly DonutSlice[]>(() =>
    (this.data()?.distributedByRecipient ?? []).map((r) => ({ key: r.mode, label: r.labelAr, value: r.servings, tone: RECIPIENT_TONES[r.mode] ?? 'neutral' })),
  );

  protected readonly flow = computed<readonly FlowStage[]>(() => {
    const h = this.data();
    if (!h) return [];
    const by = (statuses: readonly string[]) => h.linesByStatus.filter((s) => statuses.includes(s.status)).reduce((sum, s) => sum + s.count, 0);
    const link = (path: string, tab: string) => (canOpen(path, this.has, tab) ? path : null);
    return [
      { label: `مطلوب ${this.dayWord()} (حصص)`, count: h.kpis.plannedToday.value, path: link('/kitchen/production', 'lines'), query: { tab: 'lines' } },
      { label: 'بانتظار المواد', count: by(['AwaitingMaterials', 'AwaitingPurchase', 'MaterialsRejected']), path: link('/kitchen/production', 'lines'), query: { tab: 'lines' } },
      { label: 'جاهز للإنتاج', count: by(['Ready']), path: link('/kitchen/production', 'lines'), query: { tab: 'lines' } },
      { label: 'قيد الإنتاج', count: by(['InProduction', 'PartiallyProduced']), path: link('/kitchen/production', 'lines'), query: { tab: 'lines' } },
      { label: `أُنتج ${this.dayWord()} (حصص)`, count: h.kpis.producedToday.value, path: link('/kitchen/production', 'lines'), query: { tab: 'lines' } },
      { label: 'وجبات جاهزة (حصص)', count: h.readyMeals.servingsOnHand, path: link('/kitchen/meals', 'batches'), query: { tab: 'batches' } },
      { label: `صُرف ${this.dayWord()} (حصص)`, count: h.kpis.distributedToday.value, path: link('/kitchen/meals', 'distributions'), query: { tab: 'distributions' } },
    ];
  });

  // ─── production lines with their cost ───────────────────────────────────────────────────
  protected readonly showAllCosts = signal(false);
  protected readonly costRows = computed<readonly KitchenHomeLineCost[]>(() => {
    const rows = this.data()?.lineCosts?.lines ?? [];
    return this.showAllCosts() ? rows : rows.slice(0, LINE_COST_ROWS);
  });
  protected readonly hiddenCostRows = computed(() => Math.max(0, (this.data()?.lineCosts?.lines.length ?? 0) - this.costRows().length));
  protected lineName(l: KitchenHomeLineCost): string {
    return l.displayNameAr ?? l.number;
  }
  protected lineStatus(status: string): string {
    return enumLabel('kitchenLineStatus', status);
  }
  protected openCostLine(l: KitchenHomeLineCost): void {
    this.openLine(l.lineId, null);
  }

  // ─── ready meals ─────────────────────────────────────────────────────────────────────────
  protected readonly mealsLink = computed(() => this.target('/kitchen/meals', 'batches'));

  // ─── decisions ───────────────────────────────────────────────────────────────────────────
  private readonly storageKey = computed(() => {
    const id = this.permissions.employeeId();
    return id ? POSTPONE_PREFIX + id : null;
  });
  /** decision key → the day it shows again (ISO). */
  private readonly postponed = signal<Record<string, string>>({});

  constructor() {
    effect(() => {
      const key = this.storageKey();
      untracked(() => this.postponed.set(key ? readJson<Record<string, string>>(key, {}) : {}));
    });
  }

  protected readonly decisions = computed<readonly KitchenDecision[]>(() => {
    const read = this.decisionsRead.hasValue() ? this.decisionsRead.value() : null;
    if (!read) return [];
    const hidden = this.postponed();
    return read.items.filter((d) => !(hidden[d.key] && hidden[d.key] > this.today));
  });
  protected readonly decisionsTotal = computed(() => {
    const read = this.decisionsRead.hasValue() ? this.decisionsRead.value() : null;
    if (!read) return 0;
    return Math.max(0, read.total - (read.items.length - this.decisions().length));
  });
  protected readonly decisionsLoaded = computed(() => this.decisionsRead.hasValue());
  protected readonly postponedCount = computed(() => {
    const read = this.decisionsRead.hasValue() ? this.decisionsRead.value() : null;
    return read ? read.items.length - this.decisions().length : 0;
  });

  /** On a narrow screen three decisions show until «عرض الباقي». */
  protected readonly showAll = signal(false);
  protected readonly narrowLimit = NARROW_DECISIONS;

  protected buttons(d: KitchenDecision): readonly DecisionButton[] {
    const out: DecisionButton[] = [];
    d.actions.forEach((a) => {
      if (this.actionAllowed(d, a)) out.push({ id: a, label: ACTION_LABELS[a] ?? a, primary: out.length === 0 });
    });
    if (d.kind === 'PoAwaitingFinance') out.push({ id: 'remind', label: ACTION_LABELS['remind'], primary: false });
    return out;
  }

  private actionAllowed(d: KitchenDecision, action: string): boolean {
    switch (action) {
      case 'openLine':
      case 'buy':
      case 'finish':
      case 'returnLeftover':
        return !!d.entityId && canOpen('/kitchen/production', this.has, 'lines');
      case 'receive':
      case 'openPurchaseOrder':
        return !!d.entityId && canOpen('/kitchen/supply', this.has, 'purchase-orders');
      case 'distribute':
        return canOpen('/kitchen/meals', this.has, 'distributions');
      case 'waste':
        return canOpen('/kitchen/meals', this.has, 'waste');
      default:
        return false;
    }
  }

  protected severityTone(d: KitchenDecision): string {
    return d.severity === 'Danger' ? 'is-danger' : d.severity === 'Warning' ? 'is-warn' : 'is-info';
  }

  protected act(d: KitchenDecision, action: string): void {
    const id = d.entityId;
    switch (action) {
      case 'openLine':
        return this.openLine(id, null);
      case 'buy':
        return this.openLine(id, 'purchase');
      case 'finish':
        return this.openLine(id, 'finish');
      case 'returnLeftover':
        return this.openLine(id, 'return-leftover');
      case 'receive':
      case 'openPurchaseOrder':
        if (id) this.poWindow.open(id, { changed: () => this.reloadAll(), closed: () => this.reloadAll() });
        return;
      case 'distribute':
        return this.go('/kitchen/meals', { tab: 'distributions', new: '1' });
      case 'waste':
        return this.go('/kitchen/meals', id ? { tab: 'waste', new: '1', batch: id } : { tab: 'waste', new: '1' });
      case 'remind':
        return this.copy(`تذكير: ${d.titleAr}${d.entityNumber ? ' (' + d.entityNumber + ')' : ''} — ${d.detailAr}`);
    }
  }

  private copy(text: string): void {
    const done = () => this.toast.show('نُسخ النص — ألصقه في رسالتك.', 'success');
    const fail = () => this.toast.show('تعذّر النسخ تلقائيًا.', 'danger');
    try {
      const p = navigator.clipboard?.writeText(text);
      if (p) p.then(done, fail);
      else fail();
    } catch {
      fail();
    }
  }

  protected postpone(d: KitchenDecision): void {
    const key = this.storageKey();
    const until = addDays(this.today, 1);
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(this.postponed())) if (v > this.today) next[k] = v;
    next[d.key] = until;
    this.postponed.set(next);
    if (key) writeJson(key, next);
    this.toast.show('أُجّل حتى الغد.', 'info');
  }

  protected restorePostponed(): void {
    const key = this.storageKey();
    this.postponed.set({});
    if (key) writeJson(key, {});
  }

  // ─── the line's record window ────────────────────────────────────────────────────────────
  protected readonly openId = signal<string | null>(null);
  protected readonly openAction = signal<string | null>(null);

  private openLine(id: string | null, action: string | null): void {
    if (!id) return;
    this.openAction.set(action);
    this.openId.set(id);
  }
  protected close(): void {
    this.openId.set(null);
    this.openAction.set(null);
    this.reloadAll();
  }

  protected reloadAll(): void {
    this.home.reload();
    this.decisionsRead.reload();
  }

  // ─── helpers ─────────────────────────────────────────────────────────────────────────────
  private target(path: string, tab: string): Target | null {
    return canOpen(path, this.has, tab) ? { path, query: { tab } } : null;
  }

  private go(path: string, query: Record<string, string>): void {
    void this.router.navigate([path], { queryParams: query });
  }

  protected readonly canCost = computed(() => this.has(KitchenPermissions.Costing.View));
  protected readonly percentFormat: ChartFormat = (v) => (v === null ? '—' : `${number(Math.round(v))}%`);
}
