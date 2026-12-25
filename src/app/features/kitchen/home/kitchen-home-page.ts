import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PURCHASE_ORDER_WINDOW } from '@core/kitchen/purchase-order-window';
import { canOpen } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenHomeApiService } from '@data/kitchen/kitchen-home-api';
import type { KitchenDecision } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsTrend } from '@ui/chart/trend';
import { addDays, cairoHour, formatDateRange, todayCairo } from '@util/date';
import { safeRxResource } from '@util/safe-resource';
import { readJson, writeJson } from '@util/safe-storage';
import { ToastBus } from '@util/toast-bus';
import { lineAddress } from '../lines/line-address';
import { KitchenLineWindow } from '../lines/line-window';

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

const POSTPONE_PREFIX = 'ams.kitchen.home.postponed.';
const NARROW_DECISIONS = 3;

/**
 * «المطبخ»: what waits for a decision (`GET /api/kitchen/decisions`), the last seven days' figures and the ways on. The insights
 * that were here are the report «ملخص المطبخ» (association_docs#102); the figures still come from its read
 * (`GET /api/kitchen/reports/overview`). The new home (association_docs#103) replaces this page. Money is «—» when the API sends null
 * (no `Kitchen.Costing.View`).
 */
@Component({
  selector: 'app-kitchen-home-page',
  imports: [RouterLink, AmsButton, AmsTrend, KitchenLineWindow],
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

  private readonly has = (p: string) => this.permissions.has(p);

  protected readonly today = todayCairo();

  /** The week the figures are for, today in it. */
  private readonly from = addDays(this.today, -6);
  protected readonly report = safeRxResource({ params: () => true, stream: () => this.api.overview(this.from, this.today, 'day') });
  protected readonly decisionsRead = safeRxResource({ params: () => true, stream: () => this.api.decisions() });

  protected readonly data = computed(() => (this.report.hasValue() ? (this.report.value() ?? null) : null));
  protected readonly errorText = computed(() => {
    const e = this.report.error();
    return e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر تحميل أرقام المطبخ.';
  });
  protected readonly decisionsError = computed(() => {
    const e = this.decisionsRead.error();
    if (!e) return null;
    return e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر تحميل القرارات.';
  });

  // ─── header ──────────────────────────────────────────────────────────────────────────────
  protected readonly greeting = computed(() => (cairoHour() < 12 ? 'صباح الخير' : 'مساء الخير'));
  protected readonly rangeLabel = formatDateRange(this.from, this.today);

  protected readonly quickActions = computed<readonly QuickAction[]>(() => {
    const items: { key: string; label: string; path: string; tab: string; query: Record<string, string>; perm?: string }[] = [
      { key: 'line', label: 'بند إنتاج', path: '/kitchen/production', tab: 'lines', query: { tab: 'lines', new: '1' }, perm: KitchenPermissions.Production.Create },
      { key: 'board', label: 'اللوحة التشغيلية', path: '/kitchen', tab: 'board', query: { tab: 'board' } },
      { key: 'summary', label: 'ملخص المطبخ', path: '/reports', tab: 'kitchen', query: { m: 'kitchen', r: 'overview' } },
      { key: 'reports', label: 'كل تقارير المطبخ', path: '/reports', tab: 'kitchen', query: { m: 'kitchen' }, perm: KitchenPermissions.Reports.View },
      { key: 'distribute', label: 'صرف وجبات', path: '/kitchen/meals', tab: 'distributions', query: { tab: 'distributions', new: '1' }, perm: KitchenPermissions.MealDistributions.Create },
      { key: 'waste', label: 'هدر وجبات', path: '/kitchen/meals', tab: 'waste', query: { tab: 'waste', new: '1' }, perm: KitchenPermissions.MealWaste.Create },
      { key: 'store', label: 'مخزن المطبخ', path: '/kitchen/supply', tab: 'store', query: { tab: 'store' } },
    ];
    return items
      .filter((i) => (!i.perm || this.has(i.perm)) && canOpen(i.path, this.has, i.tab))
      .map((i) => ({ key: i.key, label: i.label, target: { path: i.path, query: i.query } }));
  });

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
  protected readonly line = lineAddress();
  protected readonly openAction = signal<string | null>(null);

  private openLine(id: string | null, action: string | null): void {
    if (!id) return;
    this.openAction.set(action);
    this.line.show(id);
  }
  protected close(): void {
    this.line.close();
    this.openAction.set(null);
    this.reloadAll();
  }

  protected reloadAll(): void {
    this.report.reload();
    this.decisionsRead.reload();
  }

  // ─── helpers ─────────────────────────────────────────────────────────────────────────────
  private go(path: string, query: Record<string, string>): void {
    void this.router.navigate([path], { queryParams: query });
  }
}
