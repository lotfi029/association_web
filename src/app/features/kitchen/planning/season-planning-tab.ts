import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom, map, of } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenPlanningApiService } from '@data/kitchen/kitchen-planning-api.service';
import type { MealPlanRow } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsKpiRow } from '@ui/kpi-row/kpi-row';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { enumLabel } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { count, percent, totalsKpis } from './plan-text';
import { MealPlanTargetDialog } from './meal-plan-target-dialog';
import { SeasonSelect } from './season-select';

const COLUMNS: readonly TableColumn[] = [
  { key: 'meal', label: 'الوجبة' },
  { key: 'target', label: 'المستهدف' },
  { key: 'planned', label: 'المخطط' },
  { key: 'actual', label: 'الفعلي' },
  { key: 'unplanned', label: 'غير مخطط' },
  { key: 'open', label: 'المفتوح' },
  { key: 'missed', label: 'الفائت' },
  { key: 'committed', label: 'الملتزم به' },
  { key: 'remaining', label: 'المتبقي من المستهدف' },
  { key: 'achievement', label: 'نسبة التحقيق' },
  { key: 'plans', label: 'الخطط التشغيلية' },
  { key: 'actions', label: '' },
];

/**
 * KW2 (BRD §6 MP-1..MP-6, §8.2): «خطة الموسم» — one season (`GET /api/kitchen/seasons/{id}/planning`): the season totals and
 * one row per meal plan, every figure the API's own (§8, never recomputed here). «خطة وجبة» adds a meal plan by hand with an
 * optional target (`Kitchen.Plans.Create`; the API also creates one automatically with the first operational plan or line);
 * «المستهدف» changes a target with a reason (`Kitchen.Plans.Update`; D3: below the actual is allowed, shown as over target).
 * A row opens the meal plan page. Writes only while the season is Planned or Active.
 */
@Component({
  selector: 'app-kitchen-season-planning-tab',
  imports: [
    RouterLink,
    AmsButton,
    AmsCard,
    AmsDialog,
    AmsEmpty,
    AmsField,
    AmsKpiRow,
    AmsPill,
    AmsTable,
    AmsCellTemplateDirective,
    SeasonSelect,
    MealPlanTargetDialog,
  ],
  styleUrl: './kw-page.scss',
  template: `
    <div class="pagehead">
      <div>
        <h1>خطة الموسم</h1>
        <p>
          الخطة الرئيسية لكل وجبة في الموسم ومستهدفها (اختياري)؛ أرقام كل صف مجموع خططها التشغيلية
          والإنتاج غير المرتبط بخطة.
        </p>
      </div>
      @if (canCreate() && seasonOpen()) {
        <div class="pagehead__actions">
          <ams-button variant="primary" data-testid="kmealplan-new" (click)="openAdd()"
            >خطة وجبة</ams-button
          >
        </div>
      }
    </div>

    <div class="filters">
      <app-kitchen-season-select [(value)]="seasonId" />
      @if (planning(); as p) {
        <span class="check">حالة الموسم: {{ seasonStatus(p.seasonStatus) }}</span>
      }
    </div>

    @if (!seasonId()) {
      <ams-empty message="اختر موسمًا لعرض خطته." />
    } @else if (res.isLoading() && !res.hasValue()) {
      <div class="loading">جارٍ التحميل…</div>
    } @else if (res.error()) {
      <div class="missing" role="alert">
        تعذّر تحميل خطة الموسم.
        <ams-button size="sm" (click)="res.reload()">إعادة المحاولة</ams-button>
      </div>
    } @else if (planning(); as p) {
      <ams-kpi-row label="إجماليات الموسم" [items]="kpis()" data-testid="kseason-totals" />
      @if (!seasonOpen()) {
        <p class="note">الموسم {{ seasonStatus(p.seasonStatus) }} — خططه نهائية ولا تتغير.</p>
      }
      <ams-card [flush]="true">
        @if (p.mealPlans.length === 0) {
          <ams-empty message="لا توجد خطط وجبات في هذا الموسم." />
        } @else {
          <ams-table
            [columns]="columns"
            [rows]="p.mealPlans"
            [rowId]="rowId"
            [cellText]="cellText"
            (rowClicked)="open($event.mealPlan.id)"
          >
            <ng-template amsCellTemplate="meal" let-row>
              {{ row.mealPlan.mealNameAr ?? '—' }}
              @if (row.mealPlan.isAuto) {
                <ams-pill variant="neutral">تلقائية</ams-pill>
              }
            </ng-template>
            <ng-template amsCellTemplate="target" let-row>
              {{ count(row.mealPlan.figures.target) }}
              @if (row.mealPlan.figures.overTarget > 0) {
                <ams-pill variant="warning"
                  >زيادة {{ count(row.mealPlan.figures.overTarget) }}</ams-pill
                >
              }
            </ng-template>
            <ng-template amsCellTemplate="actions" let-row>
              @if (canUpdate() && seasonOpen()) {
                <ams-button
                  variant="ghost"
                  size="sm"
                  (click)="$event.stopPropagation(); openTarget(row)"
                  >المستهدف</ams-button
                >
              }
            </ng-template>
          </ams-table>
        }
      </ams-card>
      <p class="note">
        <a routerLink="/kitchen/planning" [queryParams]="{ tab: 'operational' }">الخطط التشغيلية</a>
        ·
        <a routerLink="/kitchen/planning" [queryParams]="{ tab: 'schedule' }">جدول الإنتاج</a>
      </p>
    }

    <ams-dialog
      [(open)]="addOpen"
      title="خطة وجبة جديدة"
      saveLabel="إضافة"
      [busy]="busy()"
      testId="kmealplan-create"
      (saved)="add()"
    >
      <div class="form">
        <ams-field
          label="الوجبة"
          kind="select"
          emptyLabel="اختر الوجبة"
          [options]="mealOptions()"
          [value]="addMealId()"
          (valueChange)="addMealId.set($any($event) ?? '')"
        />
        <ams-field
          label="المستهدف (اختياري)"
          kind="number"
          [step]="1"
          [minValue]="1"
          [value]="$any(addTarget())"
          (valueChange)="addTarget.set($any($event))"
        />
        <ams-field
          label="ملاحظات"
          kind="textarea"
          [value]="addNotes()"
          (valueChange)="addNotes.set($any($event) ?? '')"
        />
        @if (formError(); as e) {
          <p class="inline-error" role="alert">{{ e }}</p>
        }
      </div>
    </ams-dialog>

    <app-kitchen-meal-plan-target-dialog
      [(open)]="targetOpen"
      [mealPlan]="targetRow()?.mealPlan ?? null"
      (saved)="res.reload()"
    />
  `,
})
export class SeasonPlanningTab {
  private readonly api = inject(KitchenPlanningApiService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly reference = inject(ReferenceStore);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly columns = COLUMNS;
  protected readonly count = count;

  protected readonly canCreate = computed(() =>
    this.permissions.has(KitchenPermissions.Plans.Create),
  );
  protected readonly canUpdate = computed(() =>
    this.permissions.has(KitchenPermissions.Plans.Update),
  );

  /** `?season=` keeps the choice across a visit to a meal plan. */
  private readonly urlSeason = toSignal(
    this.route.queryParamMap.pipe(map((q) => q.get('season') ?? '')),
    {
      initialValue: this.route.snapshot.queryParamMap.get('season') ?? '',
    },
  );
  protected readonly seasonId = signal(this.urlSeason());

  constructor() {
    effect(() => {
      const id = this.seasonId();
      if (id === untracked(this.urlSeason)) return;
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { season: id || null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    });
  }

  protected readonly res = safeRxResource({
    params: () => ({ id: this.seasonId() }),
    stream: ({ params }) => (params.id ? this.api.seasonPlanning(params.id) : of(null)),
  });
  protected readonly planning = computed(() => this.res.value() ?? null);
  protected readonly seasonOpen = computed(() =>
    ['Planned', 'Active'].includes(this.planning()?.seasonStatus ?? ''),
  );
  protected readonly kpis = computed(() => {
    const p = this.planning();
    return p ? totalsKpis(p.totals) : [];
  });

  protected seasonStatus(s: string): string {
    return enumLabel('kitchenSeasonStatus', s);
  }

  protected readonly rowId = (row: MealPlanRow) => row.mealPlan.id;
  protected readonly cellText = (row: MealPlanRow, key: string): string => {
    const f = row.mealPlan.figures;
    switch (key) {
      case 'meal':
        return row.mealPlan.mealNameAr ?? '—';
      case 'target':
        return count(f.target);
      case 'planned':
        return count(f.plannedTotal);
      case 'actual':
        return count(f.actual);
      case 'unplanned':
        return count(f.unplanned);
      case 'open':
        return count(f.open);
      case 'missed':
        return count(f.missed);
      case 'committed':
        return count(f.committed);
      case 'remaining':
        return count(f.remainingTarget);
      case 'achievement':
        return percent(f.achievementPercent);
      case 'plans':
        return count(row.plans.length);
      default:
        return '';
    }
  };

  protected open(mealPlanId: string): void {
    void this.router.navigate(['/kitchen/meal-plans', mealPlanId]);
  }

  protected readonly busy = signal(false);
  protected readonly formError = signal<string | null>(null);

  // ─── add a meal plan ───
  protected readonly addOpen = signal(false);
  protected readonly addMealId = signal('');
  protected readonly addTarget = signal<number | null>(null);
  protected readonly addNotes = signal('');
  protected readonly mealOptions = computed<readonly FieldOption[]>(() => {
    const planned = new Set((this.planning()?.mealPlans ?? []).map((r) => r.mealPlan.mealId));
    return [...this.reference.activeMeals().values()]
      .filter((m) => !planned.has(m.id))
      .sort((a, b) => a.nameAr.localeCompare(b.nameAr, 'ar'))
      .map((m) => ({ value: m.id, label: m.nameAr }));
  });

  protected openAdd(): void {
    this.addMealId.set('');
    this.addTarget.set(null);
    this.addNotes.set('');
    this.formError.set(null);
    this.addOpen.set(true);
  }

  protected async add(): Promise<void> {
    const target = this.addTarget();
    if (!this.addMealId()) {
      this.formError.set('اختر الوجبة.');
      return;
    }
    if (target !== null && (!Number.isInteger(target) || target < 1)) {
      this.formError.set('المستهدف عدد صحيح أكبر من صفر.');
      return;
    }
    this.busy.set(true);
    this.formError.set(null);
    try {
      await firstValueFrom(
        this.api.createMealPlan({
          seasonId: this.seasonId(),
          mealId: this.addMealId(),
          target,
          notes: this.addNotes().trim() || null,
        }),
      );
      this.toast.show('أُضيفت خطة الوجبة.', 'success');
      this.addOpen.set(false);
      this.res.reload();
    } catch (e) {
      this.formError.set(this.text(e));
    } finally {
      this.busy.set(false);
    }
  }

  // ─── target ───
  protected readonly targetOpen = signal(false);
  protected readonly targetRow = signal<MealPlanRow | null>(null);

  protected openTarget(row: MealPlanRow): void {
    this.targetRow.set(row);
    this.targetOpen.set(true);
  }

  private text(e: unknown): string {
    return e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'حدث خطأ.';
  }
}
