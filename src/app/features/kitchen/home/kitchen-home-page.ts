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
import type {
  KitchenDecision,
  KitchenHomeLineCost,
  KitchenReportNote,
  KitchenReportPeriod,
  KitchenReportPurchaseOrder,
} from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsTrend } from '@ui/chart/trend';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsDateRange } from '@ui/field/date-range';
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

/** The line statuses in the order a line moves (labels from `kitchenLineStatus`); Cancelled is left out. */
const LINE_STATUSES = ['Draft', 'AwaitingMaterials', 'Ready', 'InProduction', 'PartiallyProduced', 'Produced', 'ClosedShort'] as const;

/** A report section: its anchor and its name in the section bar. */
interface ReportSection {
  readonly id: string;
  readonly label: string;
}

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
 * KRP (owner, 2026-12-11): «تقارير المطبخ» - every kitchen figure for a period the user picks (7 / 30 days, this month or
 * from–to up to three years), grouped by day, week, month or year. No charts: numbers, lists and small per-period tables.
 * Two reads (`GET /api/kitchen/reports/overview`, `GET /api/kitchen/decisions`): six tiles, up to five notes, production per
 * period (a cut first / last unit is «فترة جزئية»), lines by status and the late ones, cost per meal against its target and
 * its parts, the lines with their cost (a partly produced line is «إنتاج جزئي»), materials, purchases, meals out and the
 * ready meals, and «بانتظار قرارك». Money is «—» when the API sends null (no `Kitchen.Costing.View`).
 */
@Component({
  selector: 'app-kitchen-home-page',
  imports: [
    RouterLink,
    AmsButton,
    AmsCard,
    AmsDateRange,
    AmsEmpty,
    AmsPill,
    AmsSegmented,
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

  protected readonly report = safeRxResource({
    params: () => (this.periodProblem() ? undefined : { from: this.from(), to: this.to(), groupBy: this.groupBy() }),
    stream: ({ params }) => this.api.overview(params.from, params.to, params.groupBy),
  });
  protected readonly decisionsRead = safeRxResource({ params: () => true, stream: () => this.api.decisions() });

  protected readonly data = computed(() => (this.report.hasValue() ? (this.report.value() ?? null) : null));
  protected readonly errorText = computed(() => {
    const e = this.report.error();
    return e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر تحميل تقارير المطبخ.';
  });
  protected readonly decisionsError = computed(() => {
    const e = this.decisionsRead.error();
    if (!e) return null;
    return e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر تحميل القرارات.';
  });

  // ─── header ──────────────────────────────────────────────────────────────────────────────
  protected readonly greeting = computed(() => (cairoHour() < 12 ? 'صباح الخير' : 'مساء الخير'));
  protected readonly rangeLabel = computed(() => `${formatDateOnly(this.from())} – ${formatDateOnly(this.to())}`);

  protected readonly quickActions = computed<readonly QuickAction[]>(() => {
    const items: { key: string; label: string; path: string; tab: string; extra?: Record<string, string>; perm?: string }[] = [
      { key: 'line', label: 'بند إنتاج', path: '/kitchen/production', tab: 'lines', extra: { new: '1' }, perm: KitchenPermissions.Production.Create },
      { key: 'board', label: 'اللوحة التشغيلية', path: '/kitchen', tab: 'board' },
      { key: 'reports', label: 'كل تقارير المطبخ', path: '/reports', tab: 'kitchen', extra: { m: 'kitchen' } },
      { key: 'distribute', label: 'صرف وجبات', path: '/kitchen/meals', tab: 'distributions', extra: { new: '1' }, perm: KitchenPermissions.MealDistributions.Create },
      { key: 'waste', label: 'هدر وجبات', path: '/kitchen/meals', tab: 'waste', extra: { new: '1' }, perm: KitchenPermissions.MealWaste.Create },
      { key: 'store', label: 'مخزن المطبخ', path: '/kitchen/supply', tab: 'store' },
    ];
    return items
      .filter((i) => (!i.perm || this.has(i.perm)) && canOpen(i.path, this.has, i.tab))
      .map((i) => ({ key: i.key, label: i.label, target: { path: i.path, query: { tab: i.tab, ...(i.extra ?? {}) } } }));
  });

  // ─── the section bar ─────────────────────────────────────────────────────────────────────
  protected readonly sections = computed<readonly ReportSection[]>(() => {
    const all: ReportSection[] = [
      { id: 'summary', label: 'الملخص' },
      { id: 'lines', label: 'الإنتاج' },
      { id: 'costs', label: 'التكلفة' },
      { id: 'materials', label: 'المواد' },
      { id: 'purchases', label: 'المشتريات' },
      { id: 'meals', label: 'الوجبات' },
    ];
    return this.canCost() ? all : all.filter((x) => x.id !== 'costs');
  });

  protected goTo(id: string): void {
    document.getElementById('kr-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ─── KPIs ────────────────────────────────────────────────────────────────────────────────
  protected readonly tiles = computed<readonly HomeTile[]>(() => {
    const r = this.data();
    if (!r) return [];
    const k = r.home.kpis;
    const prev = 'عن الفترة السابقة';
    const p = r.production;
    const c = r.cost;
    const m = r.meals;
    const tiles: HomeTile[] = [
      { key: 'produced', label: 'أُنتج (حصص)', value: number(k.producedInPeriod.value), change: k.producedInPeriod.changePercent, goodWhen: 'up', against: prev, detail: `مطلوب ${number(p.planned)}`, tone: null },
      {
        key: 'plan',
        label: 'تنفيذ المطلوب',
        value: this.percent(p.planPercent),
        change: null,
        goodWhen: 'up',
        against: '',
        detail: p.lateCount > 0 ? `${number(p.lateCount)} بند متأخر` : 'لا بنود متأخرة',
        tone: p.lateCount > 0 ? 'warn' : null,
      },
      { key: 'distributed', label: 'صُرف (حصص)', value: number(k.distributedInPeriod.value), change: k.distributedInPeriod.changePercent, goodWhen: 'up', against: prev, detail: `${this.percent(p.distributedPercent)} من المنتج`, tone: null },
    ];
    if (c) {
      tiles.push({
        key: 'cost',
        label: 'تكلفة الوجبة',
        value: money(c.perMeal),
        change: c.changePercent,
        goodWhen: 'down',
        against: prev,
        detail: c.target !== null ? `الهدف ${money(c.target)}` : null,
        tone: c.perMeal !== null && c.target !== null && c.perMeal > c.target ? 'warn' : null,
      });
    }
    tiles.push(
      {
        key: 'onHand',
        label: 'وجبات جاهزة (حصص)',
        value: number(m.onHand),
        change: null,
        goodWhen: 'up',
        against: '',
        detail: m.expiring > 0 ? `${number(m.expiring)} حصة تنتهي خلال 24 ساعة` : null,
        tone: m.expiring > 0 ? 'warn' : null,
      },
      {
        key: 'wasted',
        label: 'هدر الوجبات (حصص)',
        value: number(m.wasted),
        change: null,
        goodWhen: 'down',
        against: '',
        detail: m.expiredNotWrittenOff > 0 ? `${number(m.expiredNotWrittenOff)} حصة منتهية لم تُسجّل هدرًا` : null,
        tone: m.expiredNotWrittenOff > 0 ? 'danger' : null,
      },
    );
    return tiles;
  });

  // ─── notes ───────────────────────────────────────────────────────────────────────────────
  protected readonly notes = computed<readonly KitchenReportNote[]>(() => this.data()?.notes ?? []);

  protected noteVariant(s: string): 'danger' | 'warning' | 'info' {
    return s === 'Urgent' ? 'danger' : s === 'Follow' ? 'warning' : 'info';
  }
  protected noteLabel(s: string): string {
    return s === 'Urgent' ? 'عاجل' : s === 'Follow' ? 'متابعة' : 'للعلم';
  }

  // ─── production per period ───────────────────────────────────────────────────────────────
  protected periodLabel(p: KitchenReportPeriod): string {
    switch (this.data()?.groupBy ?? this.groupBy()) {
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
  protected readonly periodHeading = computed(() => {
    switch (this.data()?.groupBy ?? this.groupBy()) {
      case 'week':
        return 'الإنتاج لكل أسبوع';
      case 'month':
        return 'الإنتاج لكل شهر';
      case 'year':
        return 'الإنتاج لكل سنة';
      default:
        return 'الإنتاج لكل يوم';
    }
  });
  protected readonly hasPartial = computed(() => (this.data()?.periods ?? []).some((p) => p.partial));

  /** Lines by status, as numbers (the order a line moves); other statuses except Cancelled are «أخرى». */
  protected readonly lineStatuses = computed(() => {
    const rows = this.data()?.home.linesByStatus ?? [];
    const known = new Set<string>(LINE_STATUSES);
    const out = LINE_STATUSES.map((st) => ({ key: st as string, label: enumLabel('kitchenLineStatus', st), count: rows.find((r) => r.status === st)?.count ?? 0 }));
    const other = rows.filter((r) => !known.has(r.status) && r.status !== 'Cancelled').reduce((sum, r) => sum + r.count, 0);
    if (other > 0) out.push({ key: 'other', label: 'أخرى', count: other });
    return out;
  });
  protected readonly lineTotal = computed(() => this.lineStatuses().reduce((s, x) => s + x.count, 0));
  protected readonly linesLink = computed(() => this.target('/kitchen/production', 'lines'));

  // ─── production lines with their cost ───────────────────────────────────────────────────
  protected readonly showAllCosts = signal(false);
  protected readonly costRows = computed<readonly KitchenHomeLineCost[]>(() => {
    const rows = this.data()?.home.lineCosts?.lines ?? [];
    return this.showAllCosts() ? rows : rows.slice(0, LINE_COST_ROWS);
  });
  protected readonly hiddenCostRows = computed(() => Math.max(0, (this.data()?.home.lineCosts?.lines.length ?? 0) - this.costRows().length));
  protected lineName(l: { displayNameAr: string | null; number: string }): string {
    return l.displayNameAr ?? l.number;
  }
  protected lineStatus(status: string): string {
    return enumLabel('kitchenLineStatus', status);
  }
  protected openLineRow(lineId: string): void {
    this.openLine(lineId, null);
  }

  // ─── purchases ───────────────────────────────────────────────────────────────────────────
  protected readonly canOpenPurchases = computed(() => canOpen('/kitchen/supply', this.has, 'purchase-orders'));
  protected openPurchase(po: KitchenReportPurchaseOrder): void {
    if (!this.canOpenPurchases()) return;
    this.poWindow.open(po.id, { changed: () => this.reloadAll(), closed: () => this.reloadAll() });
  }

  // ─── meals ───────────────────────────────────────────────────────────────────────────────
  protected readonly mealsLink = computed(() => this.target('/kitchen/meals', 'batches'));
  protected readonly recipientTotal = computed(() => (this.data()?.home.distributedByRecipient ?? []).reduce((s, r) => s + r.servings, 0));
  protected share(part: number, whole: number): string {
    return whole > 0 ? `${number(Math.round((part * 1000) / whole) / 10)}%` : '—';
  }

  protected percent(v: number | null): string {
    return v === null ? '—' : `${number(v)}%`;
  }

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
    this.report.reload();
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
}
