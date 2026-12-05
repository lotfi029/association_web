import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { canOpen } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { KitchenBoardCard, KitchenDashboard } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsDate } from '@ui/date/date';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField } from '@ui/field/field';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsPill } from '@ui/pill/pill';
import { AmsSegmented, type SegmentOption } from '@ui/segmented/segmented';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';
import { ProductionLinePage } from '../lines/production-line-page';
import { kitchenPill } from '../shared/kitchen-pill';
import { KitchenRecordWindow } from '../shared/kitchen-record-window';

/** The board's four lanes, in the order a line moves through them. */
const LANES: readonly { key: string; label: string; empty: string }[] = [
  { key: 'Waiting', label: 'ينتظر المواد', empty: 'لا بنود تنتظر المواد.' },
  { key: 'Ready', label: 'جاهز', empty: 'لا بنود جاهزة.' },
  { key: 'InProduction', label: 'قيد الإنتاج', empty: 'لا بنود قيد الإنتاج.' },
  { key: 'Done', label: 'مكتمل اليوم', empty: 'لم يكتمل بند اليوم.' },
];

/** A card's main action: the one its line's record window opens on. */
interface CardAction {
  readonly id: string;
  readonly label: string;
}

/**
 * K-R4 / KL-B2: «اللوحة التشغيلية» - the day's production lines as one list (owner Q1: a list, not four lanes), filtered by stage,
 * date and search (`GET /api/kitchen/board?date&search`; no warehouse filter - it shows all production). A row shows the meal, servings, planned date and
 * how much of its materials is covered; it opens the line's record window, and its main action (طلب المواد / تأكيد تشغيلة /
 * إغلاق البند) opens that window on the action's dialog. Above: today's servings, batches expiring within 24 hours and
 * transfers to receive. KH: the kitchen dashboard's figures moved to «اللوحة» (`features/kitchen/home`). On a phone one lane shows at a time.
 */
@Component({
  selector: 'app-kitchen-production-board-page',
  imports: [
    RouterLink,
    AmsButton,
    AmsDate,
    AmsEmpty,
    AmsField,
    AmsKpiRow,
    AmsPill,
    AmsSegmented,
    KitchenRecordWindow,
    ProductionLinePage,
  ],
  templateUrl: './production-board-page.html',
  styleUrl: './production-board-page.scss',
})
export class ProductionBoardPage {
  private readonly api = inject(KitchenProductionApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errors = inject(ErrorDisplayService);
  protected readonly number = number;
  protected readonly lanes = LANES;

  /** KL-B2: the day shown (null = today on the server) and the search (line number, name or meal), applied after a pause. */
  protected readonly date = signal<string | null>(null);
  protected readonly searchInput = signal('');
  private readonly search = signal<string | null>(null);
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  protected onSearch(value: string): void {
    this.searchInput.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.search.set(value.trim() || null), 300);
  }

  protected readonly canBoard = computed(() => this.permissions.has(KitchenPermissions.Production.View));
  protected readonly canDashboard = computed(() => this.permissions.has(KitchenPermissions.Dashboard.View));

  protected readonly board = safeRxResource({
    params: () => (this.canBoard() ? { date: this.date(), search: this.search() } : undefined),
    stream: ({ params }) => this.api.board(params.date, params.search),
  });
  /** Open material requests come from the dashboard read (the board does not carry them). */
  private readonly dashboard = safeHttpResource<KitchenDashboard>(() =>
    this.canDashboard() ? '/api/kitchen/reports/dashboard' : undefined,
  );

  protected readonly data = computed(() => (this.board.hasValue() ? (this.board.value() ?? null) : null));
  protected readonly errorText = computed(() => {
    const e = this.board.error();
    return e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر تحميل لوحة الإنتاج.';
  });

  protected readonly strip = computed<readonly KpiItem[]>(() => {
    const b = this.data();
    if (!b) return [];
    const d = this.dashboard.hasValue() ? this.dashboard.value() : null;
    const items: KpiItem[] = [
      { key: 'planned', label: 'حصص مخططة اليوم', value: number(b.plannedServings) },
      { key: 'produced', label: 'حصص أُنتجت اليوم', value: number(b.producedServings) },
      {
        key: 'expiring',
        label: 'دفعات تنتهي خلال 24 ساعة',
        value: number(b.expiringBatches.length),
        tone: b.expiringBatches.length > 0 ? 'warn' : null,
      },
    ];
    if (d) {
      items.push({
        key: 'requests',
        label: 'طلبات مواد مفتوحة',
        value: number(d.openMaterialRequests),
        tone: d.openMaterialRequests > 0 ? 'warn' : null,
      });
    }
    return items;
  });

  protected readonly byLane = computed(() => {
    const out = new Map<string, KitchenBoardCard[]>(LANES.map((l) => [l.key, []]));
    for (const c of this.data()?.cards ?? []) out.get(c.lane)?.push(c);
    for (const list of out.values()) {
      list.sort(
        (a, b) =>
          a.line.plannedDate.localeCompare(b.line.plannedDate) ||
          (a.line.displayNameAr ?? a.line.mealNameAr ?? '').localeCompare(b.line.displayNameAr ?? b.line.mealNameAr ?? '', 'ar') ||
          a.line.number.localeCompare(b.line.number),
      );
    }
    return out;
  });

  /** KL-B2 (Q1 = a list): one stage at a time, or every line ('' = all). */
  protected readonly stage = signal('');
  protected readonly stageOptions = computed<readonly SegmentOption[]>(() => [
    { value: '', label: `الكل (${this.data()?.cards.length ?? 0})` },
    ...LANES.map((l) => ({ value: l.key, label: `${l.label} (${this.byLane().get(l.key)?.length ?? 0})` })),
  ]);
  protected readonly rows = computed(() => {
    const picked = this.stage();
    return LANES.filter((l) => !picked || l.key === picked).flatMap((l) => this.byLane().get(l.key) ?? []);
  });
  protected readonly emptyText = computed(() => {
    if (this.search()) return 'لا بنود تطابق البحث.';
    return LANES.find((l) => l.key === this.stage())?.empty ?? 'لا بنود لهذا اليوم.';
  });
  protected laneLabel(key: string): string {
    return LANES.find((l) => l.key === key)?.label ?? '—';
  }

  protected readonly expiringLink = computed(() => canOpen('/kitchen/meals', (p) => this.permissions.has(p), 'batches'));

  protected pill(status: string) {
    return kitchenPill('kitchenLineStatus', status);
  }

  /** The card's main action, by its line's status - offered only to someone who could do it (the window re-checks the kitchen). */
  protected action(c: KitchenBoardCard): CardAction | null {
    const s = c.line.status;
    if (c.lane === 'Done') return null;
    if (s === 'ToClose') return this.permissions.has(KitchenPermissions.Production.Produce) ? { id: 'close-out', label: 'إغلاق البند' } : null;
    if (s === 'Draft') return this.permissions.has(KitchenPermissions.Production.Create) ? { id: 'approve', label: 'اعتماد' } : null;
    if (c.lane === 'Waiting') {
      return s !== 'Draft' && this.permissions.has(KitchenPermissions.MaterialRequests.Submit) ? { id: 'request-materials', label: 'طلب المواد' } : null;
    }
    return this.permissions.has(KitchenPermissions.Production.Produce) ? { id: 'run', label: 'تشغيل' } : null;
  }

  protected coverageTone(c: KitchenBoardCard): string {
    const p = c.coveragePercent;
    if (p === null) return '';
    return p >= 100 ? 'is-full' : p >= 50 ? 'is-part' : 'is-low';
  }

  // ─── the record window ───────────────────────────────────────────────────────────────────
  protected readonly openId = signal<string | null>(null);
  protected readonly openAction = signal<string | null>(null);
  protected open(c: KitchenBoardCard, action: string | null = null): void {
    this.openAction.set(action);
    this.openId.set(c.line.id);
  }
  protected close(): void {
    this.openId.set(null);
    this.openAction.set(null);
    this.board.reload();
    this.dashboard.reload();
  }
}
