import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map, of } from 'rxjs';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenPlanningApiService } from '@data/kitchen/kitchen-planning-api.service';
import type {
  MealPlanRow,
  OperationalPlanDetail,
  PlanHistoryItem,
  PlanLineItem,
} from '@data/kitchen/models/kv2.model';
import { SeasonsApiService } from '@data/kitchen/seasons-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsIcon } from '@ui/icon/icon';
import { AmsKpiRow } from '@ui/kpi-row/kpi-row';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { formatDateRange } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';
import { KitchenDeleteDialog } from '../shared/kitchen-delete-dialog';
import { kitchenPill } from '../shared/kitchen-pill';
import { MealPlanTargetDialog } from './meal-plan-target-dialog';
import { count, historyAction, historyNote, percent, totalsKpis } from './plan-text';

const PLAN_COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'name', label: 'الخطة' },
  { key: 'period', label: 'الفترة' },
  { key: 'status', label: 'الحالة' },
  { key: 'planned', label: 'المخطط' },
  { key: 'actual', label: 'الفعلي' },
  { key: 'open', label: 'المفتوح' },
  { key: 'missed', label: 'الفائت' },
  { key: 'execution', label: 'نسبة التنفيذ' },
];

const LINE_COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'البند' },
  { key: 'date', label: 'التاريخ المخطط' },
  { key: 'planned', label: 'الحصص المخططة' },
  { key: 'produced', label: 'المنتج' },
  { key: 'status', label: 'الحالة' },
];

/**
 * KW2 (BRD §6 MP-1..MP-5, §8.2): one meal plan (`/kitchen/meal-plans/:id`) — the API's figures (missed broken down by
 * reason), its operational plans and the meal's lines with no operational plan, its history (MP-4) and «تغيير المستهدف»
 * (`Kitchen.Plans.Update`). «خطة تشغيلية» opens the operational-plan window pre-filled with this season and meal. Delete
 * through the kitchen delete dialog (kind `mealPlan`; its operational plans go with it, the lines stay unplanned - MP-5).
 */
@Component({
  selector: 'app-kitchen-meal-plan-page',
  imports: [
    RouterLink,
    AmsButton,
    AmsCard,
    AmsDate,
    AmsIcon,
    AmsKpiRow,
    AmsPill,
    AmsTable,
    AmsCellTemplateDirective,
    KitchenDeleteDialog,
    MealPlanTargetDialog,
  ],
  styleUrl: './kw-page.scss',
  template: `
    <nav class="crumbs" aria-label="مسار التنقل">
      <a
        routerLink="/kitchen/planning"
        [queryParams]="{ tab: 'season', season: mealPlan()?.seasonId ?? null }"
        >خطة الموسم</a
      >
      <ams-icon name="chevronL" [size]="14" />
      <span>{{ mealPlan()?.mealNameAr ?? 'خطة وجبة' }}</span>
    </nav>

    @if (loadError(); as msg) {
      <div class="missing" role="status" data-testid="kmealplan-missing">{{ msg }}</div>
    } @else if (!row()) {
      <div class="loading">جارٍ التحميل…</div>
    } @else {
      @let mp = row()!.mealPlan;
      <header class="head" data-testid="kmealplan-page">
        <div>
          <h1>
            <span>الخطة الرئيسية: {{ mp.mealNameAr ?? '—' }}</span>
            @if (mp.isAuto) {
              <ams-pill variant="neutral">أُنشئت تلقائيًا</ams-pill>
            }
          </h1>
          <p>
            {{ kitchenName(mp.kitchenId) }} · {{ seasonName() }}
            @if (mp.notes) {
              · {{ mp.notes }}
            }
          </p>
        </div>
        <div class="head__actions">
          @if (canCreate()) {
            <ams-button variant="primary" data-testid="kmealplan-newop" (click)="newOperational()"
              >+ خطة تشغيلية</ams-button
            >
          }
          @if (canUpdate()) {
            <ams-button
              variant="secondary"
              data-testid="kmealplan-target-btn"
              (click)="targetOpen.set(true)"
              >تغيير المستهدف</ams-button
            >
          }
          @if (canDelete()) {
            <ams-button variant="danger" data-testid="kmealplan-delete" (click)="del.start()"
              >حذف</ams-button
            >
          }
        </div>
      </header>

      <ams-kpi-row label="أرقام خطة الوجبة" [items]="kpis()" />
      <ams-card heading="المستهدف">
        <dl class="facts">
          <div>
            <dt>المتبقي من المستهدف</dt>
            <dd>{{ count(mp.figures.remainingTarget) }}</dd>
          </div>
          <div>
            <dt>المتبقي غير المخطط</dt>
            <dd>{{ count(mp.figures.remainingUnplanned) }}</dd>
          </div>
          <div>
            <dt>زيادة عن المستهدف</dt>
            <dd>{{ count(mp.figures.overTarget) }}</dd>
          </div>
          <div>
            <dt>نسبة التحقيق</dt>
            <dd>{{ percent(mp.figures.achievementPercent) }}</dd>
          </div>
        </dl>
        @if (mp.figures.targetBelowActual) {
          <p class="warn">المستهدف أقل من الفعلي — زيادة عن المستهدف (مسموح).</p>
        }
        @if (mp.figures.missedByReason.length) {
          <h3 class="sub">الفائت حسب السبب</h3>
          <ul class="history">
            @for (m of mp.figures.missedByReason; track m.reason) {
              <li>{{ missedReason(m.reason) }}: {{ count(m.missed) }}</li>
            }
          </ul>
        }
      </ams-card>

      <ams-card heading="الخطط التشغيلية" [subheading]="row()!.plans.length + ''">
        @if (row()!.plans.length === 0) {
          <p class="empty-note">لا توجد خطط تشغيلية لهذه الوجبة.</p>
        } @else {
          <ams-table
            [columns]="planColumns"
            [rows]="row()!.plans"
            [rowId]="planId"
            [cellText]="planText"
            [customizable]="false"
            (rowClicked)="openPlan($event.plan.id)"
          >
            <ng-template amsCellTemplate="number" let-row
              ><span dir="ltr">{{ row.plan.number }}</span></ng-template
            >
            <ng-template amsCellTemplate="status" let-row>
              @let p = pill(row.plan.status);
              <ams-pill [variant]="p.variant">{{ p.label }}</ams-pill>
            </ng-template>
          </ams-table>
        }
      </ams-card>

      <ams-card heading="بنود بلا خطة تشغيلية" [subheading]="row()!.unplannedLines.length + ''">
        @if (row()!.unplannedLines.length === 0) {
          <p class="empty-note">كل بنود هذه الوجبة مرتبطة بخطط تشغيلية.</p>
        } @else {
          <ams-table
            [columns]="lineColumns"
            [rows]="row()!.unplannedLines"
            [rowId]="lineId"
            [cellText]="lineText"
            [customizable]="false"
            (rowClicked)="openLine($event.lineId)"
          >
            <ng-template amsCellTemplate="number" let-row
              ><span dir="ltr">{{ row.number }}</span></ng-template
            >
            <ng-template amsCellTemplate="date" let-row
              ><ams-date [value]="row.plannedDate"
            /></ng-template>
            <ng-template amsCellTemplate="status" let-row>
              @let p = linePill(row.status);
              <ams-pill [variant]="p.variant">{{ p.label }}</ams-pill>
            </ng-template>
          </ams-table>
        }
      </ams-card>

      <ams-card heading="السجل">
        @if (history().length === 0) {
          <p class="empty-note">لا يوجد سجل.</p>
        } @else {
          <ul class="history">
            @for (h of history(); track $index) {
              <li>
                <b>{{ action(h) }}</b>
                @if (
                  h.action === 'TargetChanged' || h.action === 'Added' || h.action === 'AutoAdded'
                ) {
                  · {{ count(h.oldTarget) }} ← {{ count(h.newTarget) }}
                }
                @if (note(h.note); as n) {
                  · {{ n }}
                }
                <div class="when">
                  <ams-date [value]="h.atUtc" time /> · {{ employee(h.employeeId) }}
                </div>
              </li>
            }
          </ul>
        }
      </ams-card>

      <app-kitchen-meal-plan-target-dialog
        [(open)]="targetOpen"
        [mealPlan]="mp"
        (saved)="reload()"
      />
      <app-kitchen-delete-dialog
        #del
        kind="mealPlan"
        [id]="mp.id"
        [label]="'خطة الوجبة ' + (mp.mealNameAr ?? '')"
        (deleted)="afterDelete()"
      />
    }
  `,
  styles: `
    .sub {
      font-size: var(--fs-sm);
      margin: var(--s4) 0 var(--s2);
    }
  `,
})
export class MealPlanPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(KitchenPlanningApiService);
  private readonly seasons = inject(SeasonsApiService);
  private readonly reference = inject(ReferenceStore);
  private readonly permissions = inject(PermissionService);
  protected readonly count = count;
  protected readonly percent = percent;
  protected readonly planColumns = PLAN_COLUMNS;
  protected readonly lineColumns = LINE_COLUMNS;
  protected readonly action = historyAction;
  protected readonly note = historyNote;

  /** Unknown (no Seasons.View) counts as open - the server still decides (409 once closed). */
  private readonly seasonOpen = computed(() => {
    const status = this.seasonRes.value()?.status;
    return !status || status === 'Planned' || status === 'Active';
  });
  protected readonly canCreate = computed(() =>
    this.permissions.has(KitchenPermissions.Plans.Create) && this.seasonOpen(),
  );
  protected readonly canUpdate = computed(() =>
    this.permissions.has(KitchenPermissions.Plans.Update) && this.seasonOpen(),
  );
  protected readonly canDelete = computed(() =>
    KitchenDeleteDialog.allowed(this.permissions, 'mealPlan'),
  );

  private readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id') ?? '')), {
    initialValue: this.route.snapshot.paramMap.get('id') ?? '',
  });
  private readonly tick = signal(0);
  private readonly res = safeRxResource({
    params: () => ({ id: this.id(), t: this.tick() }),
    stream: ({ params }) => this.api.mealPlan(params.id),
  });
  private readonly historyRes = safeRxResource({
    params: () => ({ id: this.id(), t: this.tick() }),
    stream: ({ params }) => this.api.mealPlanHistory(params.id),
  });
  protected readonly row = computed<MealPlanRow | null>(() => this.res.value() ?? null);
  protected readonly mealPlan = computed(() => this.row()?.mealPlan ?? null);
  protected readonly history = computed<readonly PlanHistoryItem[]>(() =>
    [...(this.historyRes.value() ?? [])].reverse(),
  );
  protected readonly kpis = computed(() => {
    const mp = this.mealPlan();
    return mp ? totalsKpis(mp.figures) : [];
  });
  protected readonly loadError = computed(() => {
    const e = this.res.error();
    if (!e) return null;
    return e instanceof HttpErrorResponse && [400, 403, 404].includes(e.status)
      ? 'خطة الوجبة غير موجودة أو خارج صلاحياتك.'
      : 'تعذّر تحميل خطة الوجبة.';
  });

  private readonly seasonRes = safeRxResource({
    params: () => ({
      id: this.mealPlan()?.seasonId ?? '',
      can: this.permissions.has(KitchenPermissions.Seasons.View),
    }),
    stream: ({ params }) => (params.id && params.can ? this.seasons.get(params.id) : of(null)),
  });
  protected readonly seasonName = computed(() => this.seasonRes.value()?.nameAr ?? '—');

  constructor() {
    effect(() => {
      const ids = this.history()
        .map((h) => h.employeeId)
        .filter((x): x is string => !!x);
      if (ids.length) untracked(() => this.reference.resolveEmployeeNames(ids));
    });
  }

  protected kitchenName(id: string): string {
    return this.reference.kitchens().get(id)?.nameAr ?? '—';
  }

  protected employee(id: string | null): string {
    if (!id) return 'النظام';
    return this.reference.employeeNames().get(id)?.fullNameAr ?? '—';
  }

  protected missedReason(r: string): string {
    return enumLabel('kitchenMissedReason', r);
  }

  protected pill(status: string) {
    return kitchenPill('kitchenPlanStatus', status);
  }

  protected linePill(status: string) {
    return kitchenPill('kitchenLineStatus', status);
  }

  protected readonly planId = (row: OperationalPlanDetail) => row.plan.id;
  protected readonly planText = (row: OperationalPlanDetail, key: string): string => {
    const p = row.plan;
    switch (key) {
      case 'number':
        return p.number;
      case 'name':
        return p.nameAr;
      case 'period':
        return formatDateRange(p.fromDate, p.toDate);
      case 'status':
        return this.pill(p.status).label;
      case 'planned':
        return count(p.figures.planned);
      case 'actual':
        return count(p.figures.actual);
      case 'open':
        return count(p.figures.open);
      case 'missed':
        return count(p.figures.missed);
      case 'execution':
        return percent(p.figures.executionPercent);
      default:
        return '';
    }
  };

  protected readonly lineId = (row: PlanLineItem) => row.lineId;
  protected readonly lineText = (row: PlanLineItem, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'planned':
        return count(row.plannedServings);
      case 'produced':
        return count(row.producedServings);
      case 'status':
        return this.linePill(row.status).label;
      default:
        return '';
    }
  };

  protected openPlan(id: string): void {
    void this.router.navigate(['/kitchen/operational-plans', id]);
  }

  protected openLine(id: string): void {
    void this.router.navigate(['/kitchen/lines', id]);
  }

  protected newOperational(): void {
    const mp = this.mealPlan();
    if (!mp) return;
    void this.router.navigate(['/kitchen/planning'], {
      queryParams: { tab: 'operational', new: 1, season: mp.seasonId, meal: mp.mealId },
    });
  }

  protected readonly targetOpen = signal(false);

  protected reload(): void {
    this.tick.update((t) => t + 1);
  }

  protected afterDelete(): void {
    const mp = this.mealPlan();
    void this.router.navigate(['/kitchen/planning'], {
      queryParams: { tab: 'season', season: mp?.seasonId ?? null },
    });
  }
}
