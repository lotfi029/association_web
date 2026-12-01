import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { canOpen } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import type { KitchenDashboard } from '@data/kitchen/models/kv2.model';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsCardHeader } from '@ui/card-header/card-header';
import { AmsFlowStrip, type FlowStage } from '@ui/flow-strip/flow-strip';
import { AmsPill } from '@ui/pill/pill';
import { safeHttpResource } from '@util/safe-resource';
import { HttpErrorResponse } from '@angular/common/http';
import { kitchenPill } from '../shared/kitchen-pill';

/** One «يحتاج انتباه» row: a count and the tab that resolves it. */
interface AttentionItem {
  readonly key: string;
  readonly text: string;
  readonly count: number;
  readonly path: string;
  readonly tab: string | null;
  readonly tone: 'warn' | 'danger';
}

/** The line statuses that wait for someone (the attention list counts them; the others are shown in the table only). */
const WAITING_LINE_STATUSES = ['AwaitingMaterials', 'AwaitingPurchase', 'MaterialsRejected', 'Ready', 'ToClose'];

/**
 * KW7 (BRD §15, prototype `vKToday`): «لوحة المطبخ» — `GET /api/kitchen/reports/dashboard` for the header kitchen (none = every
 * kitchen in scope). KPIs, the lines by status, and «يحتاج انتباه», each item linking to the tab that resolves it — shown as a
 * link only when the caller can open that tab (FAM-W1 `canOpen`). Money is «—» without `Kitchen.Costing.View` (null).
 */
@Component({
  selector: 'app-kitchen-kitchen-dashboard-page',
  imports: [RouterLink, AmsButton, AmsCard, AmsCardHeader, AmsEmpty, AmsFlowStrip, AmsKpiRow, AmsPill],
  template: `
    @if (dashboard.error()) {
      <ams-card>
        <p class="kd__error" role="alert">{{ errorText() }}</p>
        <ams-button variant="secondary" size="sm" (click)="dashboard.reload()">إعادة المحاولة</ams-button>
      </ams-card>
    } @else if (data(); as d) {
      <ams-kpi-row label="مؤشرات المطبخ" [items]="kpis()" />

      <!-- J (K1, R5 mapping): the production flow - each stage a KV2 figure, a link where the caller can open it. -->
      <ams-card>
        <ams-card-header heading="مسار الإنتاج اليوم" />
        <div class="kd__flow"><ams-flow-strip [stages]="flow()" /></div>
      </ams-card>

      <div class="kd__grid">
        <ams-card heading="يحتاج انتباه">
          @if (attention().length === 0) {
            <ams-empty message="لا شيء ينتظر الآن." />
          } @else {
            <ul class="kd__list" data-testid="kitchen-attention">
              @for (a of attention(); track a.key) {
                <li class="kd__item">
                  <ams-pill [variant]="a.tone === 'danger' ? 'danger' : 'warning'">{{ number(a.count) }}</ams-pill>
                  @if (canFollow(a)) {
                    <a [routerLink]="a.path" [queryParams]="a.tab ? { tab: a.tab } : null">{{ a.text }}</a>
                  } @else {
                    <span>{{ a.text }}</span>
                  }
                </li>
              }
            </ul>
          }
        </ams-card>

        <ams-card heading="بنود الإنتاج حسب الحالة">
          @if (d.linesByStatus.length === 0) {
            <ams-empty message="لا بنود إنتاج." />
          } @else {
            <ul class="kd__list">
              @for (s of d.linesByStatus; track s.status) {
                <li class="kd__item kd__item--status">
                  <ams-pill [variant]="pill(s.status).variant">{{ pill(s.status).label }}</ams-pill>
                  <b class="kd__count">{{ number(s.count) }}</b>
                </li>
              }
            </ul>
            @if (canFollow({ path: '/kitchen/production', tab: 'lines' })) {
              <a class="kd__more" routerLink="/kitchen/production" [queryParams]="{ tab: 'lines' }">فتح بنود الإنتاج</a>
            }
          }
        </ams-card>
      </div>
    } @else {
      <div class="kd__loading">جارٍ التحميل…</div>
    }
  `,
  styles: `
    .kd__flow { padding: 12px 14px; }
    :host { display: block; }
    .kd__grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: var(--s4); margin-top: var(--s4); }
    .kd__list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s2); }
    .kd__item { display: flex; align-items: center; gap: var(--s3); font-size: var(--fs-body); }
    .kd__item--status { justify-content: space-between; }
    .kd__count { font-family: var(--font-num); }
    .kd__more { display: inline-block; margin-top: var(--s3); font-size: var(--fs-sm); }
    .kd__error { color: var(--danger); margin: 0 0 var(--s3); }
    .kd__loading { padding: var(--s8) var(--s5); text-align: center; color: var(--text-3); }
  `,
})
export class KitchenDashboardPage {
  private readonly scope = inject(ScopeStore);
  private readonly permissions = inject(PermissionService);
  private readonly errors = inject(ErrorDisplayService);
  protected readonly number = number;

  protected readonly dashboard = safeHttpResource<KitchenDashboard>(() => {
    const kitchenId = this.scope.selectedKitchenId();
    return kitchenId ? `/api/kitchen/reports/dashboard?kitchenId=${kitchenId}` : '/api/kitchen/reports/dashboard';
  });
  protected readonly data = computed(() => (this.dashboard.hasValue() ? this.dashboard.value() : null));

  protected readonly errorText = computed(() => {
    const e = this.dashboard.error();
    return e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر تحميل لوحة المطبخ.';
  });

  protected pill(status: string) {
    return kitchenPill('kitchenLineStatus', status);
  }

  protected canFollow(a: { readonly path: string; readonly tab: string | null }): boolean {
    return canOpen(a.path, (p) => this.permissions.has(p), a.tab);
  }

  /** J (K1): خطط → بانتظار المواد → جاهز → أُنتج اليوم → وجبات جاهزة → صُرف اليوم (PROGRESS ## J, KV2 mapping). */
  protected readonly flow = computed<readonly FlowStage[]>(() => {
    const d = this.data();
    if (!d) return [];
    const by = (statuses: readonly string[]) =>
      d.linesByStatus.filter((s) => statuses.includes(s.status)).reduce((sum, s) => sum + s.count, 0);
    const link = (path: string, tab: string | null) => (canOpen(path, (p) => this.permissions.has(p), tab) ? path : null);
    return [
      { label: 'مخطط اليوم (حصص)', count: d.plannedServingsToday, path: link('/kitchen/planning', null) },
      { label: 'بانتظار المواد', count: by(['AwaitingMaterials', 'AwaitingPurchase', 'MaterialsRejected']), path: link('/kitchen/production', 'lines') },
      { label: 'جاهز للإنتاج', count: by(['Ready', 'PartiallyProduced']), path: link('/kitchen/production', 'lines') },
      { label: 'أُنتج اليوم (حصص)', count: d.producedToday, path: link('/kitchen/production', 'lines') },
      { label: 'وجبات جاهزة (حصص)', count: d.servingsOnHand, path: link('/kitchen/meals', 'batches'), query: { tab: 'batches' } },
      { label: 'صُرف اليوم (حصص)', count: d.distributedServingsToday, path: link('/kitchen/meals', 'distributions'), query: { tab: 'distributions' } },
    ];
  });

  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const d = this.data();
    if (!d) return [];
    const planned = d.plannedThisSeason > 0 ? ` من ${number(d.plannedThisSeason)} مخطط` : null;
    return [
      { key: 'producedToday', label: 'حصص أُنتجت اليوم', value: number(d.producedToday) },
      { key: 'producedSeason', label: 'حصص أُنتجت هذا الموسم', value: number(d.producedThisSeason), detail: planned },
      { key: 'missed', label: 'حصص فائتة هذا الموسم', value: number(d.missedThisSeason), tone: d.missedThisSeason > 0 ? 'warn' : null },
      { key: 'onHand', label: 'حصص جاهزة متاحة', value: number(d.servingsOnHand) },
      {
        key: 'expiring',
        label: 'دفعات تنتهي خلال 24 ساعة',
        value: number(d.batchesExpiringIn24h),
        tone: d.batchesExpiringIn24h > 0 ? 'warn' : null,
      },
      {
        key: 'expired',
        label: 'حصص منتهية لم تُهدر',
        value: number(d.expiredServingsOnHand),
        tone: d.expiredServingsOnHand > 0 ? 'danger' : null,
      },
      { key: 'seasons', label: 'مواسم نشطة', value: number(d.activeSeasons) },
      { key: 'cost', label: 'تكلفة الموسم', value: money(d.costThisSeason) },
      { key: 'perServing', label: 'تكلفة الحصة', value: money(d.costPerServingThisSeason) },
    ];
  });

  protected readonly attention = computed<readonly AttentionItem[]>(() => {
    const d = this.data();
    if (!d) return [];
    const waitingLines = d.linesByStatus
      .filter((s) => WAITING_LINE_STATUSES.includes(s.status))
      .reduce((sum, s) => sum + s.count, 0);
    const items: AttentionItem[] = [
      { key: 'transfers', text: 'تحويلات بانتظار الاستلام', count: d.transfersToReceive, path: '/kitchen/supply', tab: 'transfers', tone: 'warn' },
      {
        key: 'expiring',
        text: 'دفعات وجبات تنتهي خلال 24 ساعة',
        count: d.batchesExpiringIn24h,
        path: '/kitchen/meals',
        tab: 'batches',
        tone: 'warn',
      },
      {
        key: 'expired',
        text: 'حصص منتهية الصلاحية لم تُهدر',
        count: d.expiredServingsOnHand,
        path: '/kitchen/meals',
        tab: 'batches',
        tone: 'danger',
      },
      { key: 'extras', text: 'مواد إضافية بانتظار الاعتماد', count: d.pendingExtras, path: '/kitchen/production', tab: 'extras', tone: 'warn' },
      {
        key: 'materialRequests',
        text: 'طلبات مواد مفتوحة',
        count: d.openMaterialRequests,
        path: '/kitchen/supply',
        tab: 'material-requests',
        tone: 'warn',
      },
      {
        key: 'distributions',
        text: 'أذون صرف وجبات لم تُسلَّم',
        count: d.distributionsOpen,
        path: '/kitchen/meals',
        tab: 'distributions',
        tone: 'warn',
      },
      {
        key: 'plans',
        text: 'خطط تشغيلية تنتهي خلال 3 أيام',
        count: d.plansEndingIn3Days,
        path: '/kitchen/planning',
        tab: 'operational',
        tone: 'warn',
      },
      { key: 'lines', text: 'بنود إنتاج تنتظر إجراءً', count: waitingLines, path: '/kitchen/production', tab: 'lines', tone: 'warn' },
    ];
    return items.filter((a) => a.count > 0);
  });
}
