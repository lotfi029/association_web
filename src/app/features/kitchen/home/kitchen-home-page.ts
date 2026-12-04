import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PURCHASE_ORDER_WINDOW } from '@core/kitchen/purchase-order-window';
import { canOpen } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions, KitchenPermissions } from '@core/permissions/permissions';
import { KitchenHomeApiService } from '@data/kitchen/kitchen-home-api';
import type { KitchenDecision, KitchenHomeInsight, KitchenHomeKpi } from '@data/kitchen/models/kv2.model';
import { KitchenLookupsApiService } from '@data/kitchen/kitchen-lookups-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsBarPair, type BarPairPoint } from '@ui/chart/bar-pair';
import type { ChartFormat, ChartSeries, ChartTone } from '@ui/chart/chart';
import { AmsLineChart, type LinePoint } from '@ui/chart/line-chart';
import { AmsSplitBar, type SplitRow } from '@ui/chart/split-bar';
import { AmsStackedBar, type StackedSegment } from '@ui/chart/stacked-bar';
import { AmsTrend } from '@ui/chart/trend';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField } from '@ui/field/field';
import { AmsFlowStrip, type FlowStage } from '@ui/flow-strip/flow-strip';
import { AmsPill } from '@ui/pill/pill';
import { addDays, cairoHour, formatDateOnly, formatDayMonth, todayCairo, weekdayOf } from '@util/date';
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

const WEEKDAYS_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

const ACTION_LABELS: Record<string, string> = {
  distribute: 'صرف',
  waste: 'هدر',
  buy: 'شراء المواد',
  openLine: 'فتح البند',
  finish: 'إنهاء الإنتاج',
  receive: 'استلام',
  openPurchaseOrder: 'فتح أمر الشراء',
  openTransfer: 'فتح التحويل',
  approve: 'اعتماد',
  reject: 'رفض',
  openFund: 'فتح الصندوق',
  remind: 'نسخ تذكير',
  funding: 'طلب تمويل',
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

const SPEND_TONES: Record<string, ChartTone> = { Materials: 'produced', Labour: 'planned', Gas: 'warning', Other: 'neutral' };

const POSTPONE_PREFIX = 'ams.kitchen.home.postponed.';
const NARROW_DECISIONS = 3;

/**
 * KH (option ز, plan Part B): «اللوحة» — the kitchen's home. Two reads (`GET /api/kitchen/home`, `GET /api/kitchen/decisions`)
 * for the picked warehouse (none = every line) and the picked day: the KPIs with their comparisons, up to three insights,
 * six charts (the week, the lines by status, the cost per serving against its target, the fund's spend,
 * the production flow) and «بانتظار قرارك» — each decision with its own actions. A line opens in the line's record window,
 * a purchase order in its own window, everything else on its page; every link is shown only when the caller can open it.
 * Money is «—» when the API sends null (no `Kitchen.Costing.View`). Postponing hides a decision until tomorrow (per
 * employee, keyed by the decision's `key`, which changes with its facts).
 */
@Component({
  selector: 'app-kitchen-home-page',
  imports: [
    RouterLink,
    AmsBarPair,
    AmsButton,
    AmsCard,
    AmsEmpty,
    AmsField,
    AmsFlowStrip,
    AmsLineChart,
    AmsPill,
    AmsSplitBar,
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
  private readonly lookups = inject(KitchenLookupsApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastBus);
  private readonly poWindow = inject(PURCHASE_ORDER_WINDOW);

  protected readonly number = number;
  protected readonly money = money;
  protected readonly formatDate = formatDateOnly;
  protected readonly moneyFormat: ChartFormat = (v) => money(v);
  protected readonly numberFormat: ChartFormat = (v) => number(v);

  private readonly has = (p: string) => this.permissions.has(p);

  protected readonly today = todayCairo();
  /** The picked day (ISO); today by default. */
  protected readonly date = signal(this.today);

  /** PNK: the warehouse filter (null = every line). */
  protected readonly warehouseId = signal<string | null>(null);
  private readonly warehouses = safeRxResource({ params: () => true, stream: () => this.lookups.warehouses('All') });
  protected readonly warehouseOptions = computed(() =>
    (this.warehouses.hasValue() ? this.warehouses.value() : []).filter((w) => w.isActive).map((w) => ({ value: w.id, label: w.nameAr })),
  );

  protected readonly home = safeRxResource({
    params: () => ({ warehouseId: this.warehouseId(), date: this.date() }),
    stream: ({ params }) => this.api.home(params.warehouseId, params.date === this.today ? null : params.date),
  });
  protected readonly decisionsRead = safeRxResource({
    params: () => ({ warehouseId: this.warehouseId() }),
    stream: ({ params }) => this.api.decisions(params.warehouseId),
  });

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
  protected readonly greeting = computed(() => {
    return cairoHour() < 12 ? 'صباح الخير' : 'مساء الخير';
  });
  protected readonly warehouseName = computed(() => {
    const id = this.warehouseId();
    if (!id) return 'كل المخازن';
    return this.warehouseOptions().find((w) => w.value === id)?.label ?? '—';
  });
  protected readonly dayLabel = computed(() => {
    const d = this.date();
    return d === this.today ? 'اليوم' : WEEKDAYS_AR[weekdayOf(d)];
  });

  protected pickDate(value: string | null): void {
    if (!value) return;
    this.date.set(value > this.today ? this.today : value);
  }

  protected readonly quickActions = computed<readonly QuickAction[]>(() => {
    const items: { key: string; label: string; path: string; tab: string; extra?: Record<string, string>; perm?: string }[] = [
      { key: 'line', label: 'بند إنتاج', path: '/kitchen/production', tab: 'lines', extra: { new: '1' }, perm: KitchenPermissions.Production.Create },
      { key: 'board', label: 'اللوحة التشغيلية', path: '/kitchen', tab: 'board' },
      { key: 'distribute', label: 'صرف وجبات', path: '/kitchen/meals', tab: 'distributions', extra: { new: '1' }, perm: KitchenPermissions.MealDistributions.Create },
      { key: 'waste', label: 'هدر وجبات', path: '/kitchen/meals', tab: 'waste', extra: { new: '1' }, perm: KitchenPermissions.MealWaste.Create },
      { key: 'transfers', label: 'استلام التحويلات', path: '/kitchen/supply', tab: 'material-requests', extra: { part: 'transfers' } },
      { key: 'store', label: 'مخزن المطبخ', path: '/kitchen/supply', tab: 'store' },
    ];
    return items
      .filter((i) => (!i.perm || this.has(i.perm)) && canOpen(i.path, this.has, i.tab))
      .map((i) => ({ key: i.key, label: i.label, target: { path: i.path, query: { tab: i.tab, ...(i.extra ?? {}) } } }));
  });

  // ─── KPIs ────────────────────────────────────────────────────────────────────────────────
  protected readonly tiles = computed<readonly HomeTile[]>(() => {
    const h = this.data();
    if (!h) return [];
    const k = h.kpis;
    const weekAgo = 'عن نفس اليوم الأسبوع الماضي';
    const tile = (key: string, label: string, kpi: KitchenHomeKpi, against: string, detail: string | null = null): HomeTile => ({
      key,
      label,
      value: number(kpi.value),
      change: kpi.changePercent,
      goodWhen: 'up',
      against,
      detail,
      tone: null,
    });
    const out: HomeTile[] = [
      tile('planned', 'حصص مطلوبة', k.plannedToday, weekAgo),
      tile('produced', 'حصص أُنتجت', k.producedToday, weekAgo),
      tile('distributed', 'حصص صُرفت', k.distributedToday, weekAgo),
      tile('last30', 'أُنتج في 30 يومًا', k.producedLast30Days, 'عن 7 أيام مضت'),
    ];
    out.push({
      key: 'cost',
      label: 'تكلفة الحصة',
      value: money(k.costPerServing?.value ?? null),
      change: k.costPerServing?.changePercent ?? null,
      goodWhen: 'down',
      against: 'عن 7 أيام مضت',
      detail: null,
      tone: null,
    });
    out.push({
      key: 'onHand',
      label: 'وجبات جاهزة (حصص)',
      value: number(k.servingsOnHand),
      change: null,
      goodWhen: 'up',
      against: '',
      detail: k.batchesExpiringIn24h > 0 ? `${number(k.batchesExpiringIn24h)} دفعة تنتهي خلال 24 ساعة` : null,
      tone: k.batchesExpiringIn24h > 0 ? 'warn' : null,
    });
    return out;
  });

  // ─── insights ────────────────────────────────────────────────────────────────────────────
  protected readonly insights = computed(() => (this.data()?.insights ?? []).slice(0, 3));

  protected insightTarget(i: KitchenHomeInsight): Target | null {
    switch (i.action) {
      case 'lines':
        return this.target('/kitchen/production', 'lines');
      case 'meals':
        return this.target('/kitchen/meals', 'batches');
      case 'fund':
        return this.target('/finance/accounts', 'accounts');
      case 'costs':
        return canOpen('/reports', this.has, 'kitchen') ? { path: '/reports', query: { m: 'kitchen', r: 'cost-per-serving' } } : null;
      default:
        return null;
    }
  }

  protected severityVariant(s: string): 'danger' | 'warning' | 'info' {
    return s === 'Danger' ? 'danger' : s === 'Warning' ? 'warning' : 'info';
  }
  protected severityLabel(s: string): string {
    return s === 'Danger' ? 'عاجل' : s === 'Warning' ? 'تنبيه' : 'للعلم';
  }

  // ─── charts ──────────────────────────────────────────────────────────────────────────────
  protected readonly weekSeries: readonly ChartSeries[] = [
    { key: 'planned', label: 'مطلوب', tone: 'planned' },
    { key: 'produced', label: 'أُنتج', tone: 'produced' },
    { key: 'distributed', label: 'صُرف', tone: 'distributed' },
  ];
  protected readonly week = computed<readonly BarPairPoint[]>(() =>
    (this.data()?.daily ?? []).map((d) => ({
      key: d.date,
      label: WEEKDAYS_AR[weekdayOf(d.date)],
      values: [d.planned, d.produced, d.distributed],
    })),
  );

  protected readonly lineSegments = computed<readonly StackedSegment[]>(() => {
    const rows = this.data()?.dashboard.linesByStatus ?? [];
    const known = new Set(LINE_STATUS_TONES.map((s) => s.status));
    const segs: StackedSegment[] = LINE_STATUS_TONES.map((s) => ({
      key: s.status,
      label: this.lineLabel(s.status),
      value: rows.find((r) => r.status === s.status)?.count ?? 0,
      tone: s.tone,
    }));
    const other = rows.filter((r) => !known.has(r.status) && r.status !== 'Cancelled').reduce((sum, r) => sum + r.count, 0);
    if (other > 0) segs.push({ key: 'other', label: 'أخرى', value: other, tone: 'neutral' });
    return segs.filter((s) => s.value > 0);
  });
  protected readonly linesLink = computed(() => this.target('/kitchen/production', 'lines'));

  private lineLabel(status: string): string {
    const map: Record<string, string> = {
      Draft: 'مسودة',
      AwaitingMaterials: 'بانتظار المواد',
      Ready: 'جاهز',
      InProduction: 'قيد الإنتاج',
      PartiallyProduced: 'أُنتج جزئيًا',
      Produced: 'مُنتج',
      ClosedShort: 'أُغلق ناقصًا',
    };
    return map[status] ?? status;
  }

  protected readonly costPoints = computed<readonly LinePoint[]>(() =>
    (this.data()?.mealCost?.weeks ?? []).map((w) => ({ key: w.from, label: formatDayMonth(w.from), value: w.costPerServing })),
  );
  protected readonly hasCost = computed(() => this.costPoints().some((p) => p.value !== null));

  protected readonly spendRows = computed<readonly SplitRow[]>(() =>
    (this.data()?.fund?.spend ?? []).map((s) => ({ key: s.kind, label: s.labelAr, value: s.amount, tone: SPEND_TONES[s.kind] ?? 'neutral' })),
  );
  protected readonly fundLink = computed(() => this.target('/finance/accounts', 'accounts'));

  protected readonly flow = computed<readonly FlowStage[]>(() => {
    const d = this.data()?.dashboard;
    if (!d) return [];
    const by = (statuses: readonly string[]) => d.linesByStatus.filter((s) => statuses.includes(s.status)).reduce((sum, s) => sum + s.count, 0);
    const link = (path: string, tab: string) => (canOpen(path, this.has, tab) ? path : null);
    return [
      { label: 'مطلوب (حصص)', count: d.plannedServingsToday, path: link('/kitchen/production', 'lines'), query: { tab: 'lines' } },
      { label: 'بانتظار المواد', count: by(['AwaitingMaterials', 'AwaitingPurchase', 'MaterialsRejected']), path: link('/kitchen/production', 'lines'), query: { tab: 'lines' } },
      { label: 'جاهز للإنتاج', count: by(['Ready']), path: link('/kitchen/production', 'lines'), query: { tab: 'lines' } },
      { label: 'قيد الإنتاج', count: by(['InProduction', 'PartiallyProduced']), path: link('/kitchen/production', 'lines'), query: { tab: 'lines' } },
      { label: 'أُنتج (حصص)', count: d.producedToday, path: link('/kitchen/production', 'lines'), query: { tab: 'lines' } },
      { label: 'وجبات جاهزة (حصص)', count: d.servingsOnHand, path: link('/kitchen/meals', 'batches'), query: { tab: 'batches' } },
      { label: 'صُرف (حصص)', count: d.distributedServingsToday, path: link('/kitchen/meals', 'distributions'), query: { tab: 'distributions' } },
    ];
  });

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
    if (d.kind === 'FundLow') out.push({ id: 'funding', label: ACTION_LABELS['funding'], primary: out.length === 0 });
    return out;
  }

  private actionAllowed(d: KitchenDecision, action: string): boolean {
    switch (action) {
      case 'openLine':
      case 'buy':
      case 'finish':
        return !!d.entityId && canOpen('/kitchen/production', this.has, 'lines');
      case 'receive':
      case 'openPurchaseOrder':
        return !!d.entityId && canOpen('/kitchen/supply', this.has, 'purchase-orders');
      case 'openTransfer':
        return !!d.entityId && canOpen('/kitchen/supply', this.has, 'material-requests');
      case 'approve':
      case 'reject':
        return !!d.entityId && canOpen('/kitchen/production', this.has, 'extras');
      case 'distribute':
        return canOpen('/kitchen/meals', this.has, 'distributions');
      case 'waste':
        return canOpen('/kitchen/meals', this.has, 'waste');
      case 'openFund':
        return canOpen('/finance/accounts', this.has, 'accounts');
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
      case 'receive':
      case 'openPurchaseOrder':
        if (id) this.poWindow.open(id, { changed: () => this.reloadAll(), closed: () => this.reloadAll() });
        return;
      case 'openTransfer':
        return this.go('/kitchen/supply', { tab: 'material-requests', part: 'transfers', open: id ?? '' });
      case 'approve':
      case 'reject':
        return this.go('/kitchen/production', { tab: 'extras', open: id ?? '' });
      case 'distribute':
        return this.go('/kitchen/meals', { tab: 'distributions', new: '1' });
      case 'waste':
        return this.go('/kitchen/meals', id ? { tab: 'waste', new: '1', batch: id } : { tab: 'waste', new: '1' });
      case 'openFund':
        return this.go('/finance/accounts', { tab: 'accounts' });
      case 'remind':
        return this.copy(`تذكير: ${d.titleAr}${d.entityNumber ? ' (' + d.entityNumber + ')' : ''} — ${d.detailAr}`);
      case 'funding':
        return this.requestFunding(d);
    }
  }

  private requestFunding(d: KitchenDecision): void {
    if (this.has(FinancePermissions.Transactions.Create) && canOpen('/finance/transactions', this.has, 'register')) {
      this.go('/finance/transactions', { tab: 'register', new: '1', kind: 'Transfer' });
      return;
    }
    const f = this.data()?.fund;
    const note = f
      ? `طلب تمويل لـ${f.nameAr}: الرصيد ${money(f.balance)}` +
        (f.daysOfCover !== null ? `، يكفي نحو ${number(f.daysOfCover)} يوم` : '') +
        ` بمتوسط صرف يومي ${money(f.averageDailySpend)}.`
      : `طلب تمويل: ${d.titleAr} — ${d.detailAr}`;
    this.copy(note);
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
