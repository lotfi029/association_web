import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom, of } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { openOnNewParam } from '@core/router/new-param';
import { KitchenPlanningApiService } from '@data/kitchen/kitchen-planning-api.service';
import type { OperationalPlanSummary } from '@data/kitchen/models/kv2.model';
import { SeasonsApiService } from '@data/kitchen/seasons-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { formatDateRange } from '@util/date';
import { ENUM_LABELS, enumLabel } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { kitchenPill } from '../shared/kitchen-pill';
import { SeasonBanner } from '../shared/season-banner';
import { count, percent } from './plan-text';
import { SeasonSelect } from './season-select';
import type { KpiItem } from '@ui/kpi-row/kpi-row';
import { number } from '@core/format/format';
import { KitchenListShell, countBy, matchesSearch, statusChips } from '../shared/kitchen-list-shell';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'name', label: 'الخطة' },
  { key: 'meal', label: 'الوجبة' },
  { key: 'period', label: 'الفترة' },
  { key: 'status', label: 'الحالة' },
  { key: 'planned', label: 'المخطط' },
  { key: 'actual', label: 'الفعلي' },
  { key: 'open', label: 'المفتوح' },
  { key: 'missed', label: 'الفائت' },
  { key: 'execution', label: 'نسبة التنفيذ' },
  { key: 'lines', label: 'البنود' },
];

interface PlanForm {
  readonly seasonId: string;
  readonly mealId: string;
  readonly nameAr: string;
  readonly plannedQty: number | null;
  readonly fromDate: string;
  readonly toDate: string;
  readonly description: string;
}

/**
 * KW2 (BRD §7 OP-1..OP-10): «الخطط التشغيلية» — `GET /api/kitchen/operational-plans` (header kitchen, season, meal, status,
 * period), paged on the client; a row opens the plan page. «جديد» (`?new=1`, optional `season` / `meal` presets,
 * `Kitchen.Plans.Create`) asks season, meal, name, quantity and dates; the description under «المزيد». OP-2: once season and
 * meal are chosen the window shows that meal plan's figures (the API's). The plan is created under its meal plan (made
 * automatically when missing, MP-2).
 */
@Component({
  selector: 'app-kitchen-operational-plans-list',
  imports: [
    KitchenListShell,
    AmsButton,
    AmsDateRange,
    AmsEmpty,
    AmsField,
    AmsPager,
    AmsPill,
    AmsQuickCreate,
    AmsTable,
    AmsCellTemplateDirective,
    SeasonBanner,
    SeasonSelect,
  ],
  styleUrl: './kw-page.scss',
  template: `
    <div class="pagehead">
      <div>
        <h1>الخطط التشغيلية</h1>
        <p>
          كمية وجبة في فترة، تحت خطة الوجبة في الموسم. تنتهي تلقائيًا بعد تاريخ نهايتها: مكتملة إن
          بلغ الفعلي المخطط، وإلا مغلقة والباقي فائت.
        </p>
      </div>
      @if (canCreate()) {
        <div class="pagehead__actions">
          <ams-button variant="primary" data-testid="kop-new" (click)="openCreate()"
            >خطة تشغيلية</ams-button
          >
        </div>
      }
    </div>

    <app-season-banner />

    <app-kitchen-list-shell
      testId="kop"
      searchPlaceholder="ابحث برقم الخطة أو اسمها أو الوجبة"
      [(search)]="search"
      [kpis]="kpis()"
      [chips]="chips()"
      [(chip)]="chip"
      [hasFilters]="true"
      [filtersChosen]="filtersChosen()"
      [total]="rows().length"
      unit="خطة"
      (cleared)="clearFilters()"
    >
      <div shellFilters class="shell-filters">
        <app-kitchen-season-select [(value)]="seasonId" [allowAll]="true" [defaultActive]="false" />
        <ams-field
          label="الوجبة"
          kind="select"
          [optional]="true"
          emptyLabel="كل الوجبات"
          [options]="mealFilterOptions()"
          [value]="mealId()"
          (valueChange)="mealId.set($any($event) ?? '')"
        />
        <ams-date-range [(from)]="from" [(to)]="to" />
      </div>
      @if (res.isLoading() && !res.hasValue()) {
        <div class="loading">جارٍ التحميل…</div>
      } @else if (res.error()) {
        <div class="missing" role="alert">
          تعذّر تحميل الخطط التشغيلية.
          <ams-button size="sm" (click)="res.reload()">إعادة المحاولة</ams-button>
        </div>
      } @else if (rows().length === 0) {
        <ams-empty [message]="all().length ? 'لا نتائج لهذه الفلاتر.' : 'لا توجد خطط تشغيلية.'" />
      } @else {
        <ams-table
          label="الخطط التشغيلية"
          [stack]="true"
          [columns]="columns"
          [rows]="page().rows"
          [rowId]="rowId"
          [cellText]="cellText"
          (rowClicked)="open($event.id)"
        >
          <ng-template amsCellTemplate="number" let-row
            ><span dir="ltr">{{ row.number }}</span></ng-template
          >
          <ng-template amsCellTemplate="status" let-row>
            @let p = pill(row.status);
            <ams-pill [variant]="p.variant">{{ p.label }}</ams-pill>
          </ng-template>
        </ams-table>
        <ams-pager
          [page]="paging.page()"
          [pageSize]="paging.pageSize()"
          [totalCount]="page().totalCount"
          (pageChanged)="paging.changed($event)"
        />
      }
    </app-kitchen-list-shell>

    <ams-quick-create
      title="خطة تشغيلية جديدة"
      saveLabel="إنشاء الخطة"
      [(open)]="createOpen"
      [busy]="creating()"
      testId="kop-create"
      (saved)="create()"
    >
      <div class="formgrid">
        <ams-field
          label="الموسم"
          kind="select"
          emptyLabel="اختر الموسم"
          [options]="openSeasonOptions()"
          [value]="form().seasonId"
          (valueChange)="patch({ seasonId: $any($event) ?? '' })"
        />
        <ams-field
          label="الوجبة"
          kind="select"
          emptyLabel="اختر الوجبة"
          [options]="activeMealOptions()"
          [value]="form().mealId"
          (valueChange)="patch({ mealId: $any($event) ?? '' })"
        />
        <ams-field
          label="اسم الخطة"
          [value]="form().nameAr"
          (valueChange)="patch({ nameAr: $any($event) ?? '' })"
        />
        <ams-field
          label="الكمية المخططة (حصص)"
          kind="number"
          [step]="1"
          [minValue]="1"
          [value]="$any(form().plannedQty)"
          (valueChange)="patch({ plannedQty: $any($event) })"
        />
        <ams-field
          label="من"
          kind="date"
          [value]="form().fromDate"
          (valueChange)="patch({ fromDate: $any($event) ?? '' })"
        />
        <ams-field
          label="إلى"
          kind="date"
          [minDate]="form().fromDate || null"
          [value]="form().toDate"
          (valueChange)="patch({ toDate: $any($event) ?? '' })"
        />
      </div>
      @if (mealCard(); as c) {
        <div class="mealcard" data-testid="kop-mealcard">
          <b>خطة الوجبة في الموسم</b>
          <span
            >المستهدف {{ count(c.target) }} · المخطط {{ count(c.plannedTotal) }} · الفعلي
            {{ count(c.actual) }} · المفتوح {{ count(c.open) }} · الفائت {{ count(c.missed) }} ·
            المتبقي {{ count(c.remainingTarget) }}</span
          >
        </div>
      } @else if (form().seasonId && form().mealId && cardRes.hasValue()) {
        <p class="note">لا توجد خطة لهذه الوجبة في الموسم بعد — تُنشأ تلقائيًا مع هذه الخطة.</p>
      }
      <div qcDetails class="formgrid">
        <ams-field
          class="span-all"
          label="الوصف"
          kind="textarea"
          [value]="form().description"
          (valueChange)="patch({ description: $any($event) ?? '' })"
        />
      </div>
      @if (createError(); as e) {
        <p class="inline-error" role="alert">{{ e }}</p>
      }
    </ams-quick-create>
  `,
  styles: `
    .mealcard {
      display: flex;
      flex-direction: column;
      gap: var(--s1);
      margin-top: var(--s3);
      padding: var(--s2) var(--s3);
      border: 1px solid var(--border);
      border-radius: var(--r-sm);
      font-size: 13px;
    }
  `,
})
export class OperationalPlansList {
  private readonly api = inject(KitchenPlanningApiService);
  private readonly seasonsApi = inject(SeasonsApiService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly reference = inject(ReferenceStore);
  private readonly scope = inject(ScopeStore);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly columns = COLUMNS;
  protected readonly count = count;

  protected readonly canCreate = computed(() =>
    this.permissions.has(KitchenPermissions.Plans.Create),
  );

  // ─── filters ───
  private readonly presetSeason = this.route.snapshot.queryParamMap.get('season') ?? '';
  private readonly presetMeal = this.route.snapshot.queryParamMap.get('meal') ?? '';
  protected readonly seasonId = signal(
    this.route.snapshot.queryParamMap.get('new') === '1' ? '' : this.presetSeason,
  );
  protected readonly mealId = signal('');
  protected readonly search = signal('');
  protected readonly chip = signal('all');
  protected readonly from = signal('');
  protected readonly to = signal('');

  protected readonly mealFilterOptions = computed<readonly FieldOption[]>(() =>
    [...this.reference.meals().values()]
      .sort((a, b) => a.nameAr.localeCompare(b.nameAr, 'ar'))
      .map((m) => ({ value: m.id, label: m.nameAr })),
  );
  protected readonly activeMealOptions = computed<readonly FieldOption[]>(() =>
    [...this.reference.activeMeals().values()]
      .sort((a, b) => a.nameAr.localeCompare(b.nameAr, 'ar'))
      .map((m) => ({ value: m.id, label: m.nameAr })),
  );

  protected readonly res = safeRxResource({
    params: () => ({
      kitchenId: this.scope.selectedKitchenId(),
      seasonId: this.seasonId(),
      mealId: this.mealId(),
      from: this.from(),
      to: this.to(),
    }),
    stream: ({ params }) =>
      this.api.operationalPlans({
        kitchenId: params.kitchenId,
        seasonId: params.seasonId || null,
        mealId: params.mealId || null,
        status: null,
        from: params.from || null,
        to: params.to || null,
      }),
  });
  protected readonly all = computed<readonly OperationalPlanSummary[]>(() => this.res.value() ?? []);
  protected readonly rows = computed(() =>
    this.all().filter(
      (r) => (this.chip() === 'all' || r.status === this.chip()) && matchesSearch(this.search(), r.number, r.nameAr, r.mealNameAr),
    ),
  );
  protected readonly chips = computed(() =>
    statusChips(Object.keys(ENUM_LABELS.kitchenPlanStatus), ENUM_LABELS.kitchenPlanStatus, this.res.hasValue() ? countBy(this.all(), (r) => r.status) : null, this.chip()),
  );
  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const all = this.all();
    const n = (s: string) => all.filter((r) => r.status === s).length;
    return [
      { key: 'progress', label: 'قيد التنفيذ', value: number(n('InProgress')) },
      { key: 'approved', label: 'معتمدة لم تبدأ', value: number(n('Approved')) },
      { key: 'draft', label: 'مسودات', value: number(n('Draft')) },
      { key: 'closed', label: 'مغلقة بفائت', value: number(n('Closed')) },
    ];
  });
  protected readonly filtersChosen = computed(() => [this.seasonId(), this.mealId(), this.from() || this.to()].filter((v) => !!v).length);
  protected clearFilters(): void {
    this.seasonId.set('');
    this.mealId.set('');
    this.from.set('');
    this.to.set('');
  }
  protected readonly paging = new PagingQuery(
    () => [
      this.scope.selectedKitchenId(),
      this.seasonId(),
      this.mealId(),
      this.chip(),
      this.search(),
      this.from(),
      this.to(),
    ],
    { total: () => this.rows().length },
  );
  protected readonly page = computed(() =>
    clientPage(this.rows(), this.paging.page(), this.paging.pageSize()),
  );

  protected pill(status: string) {
    return kitchenPill('kitchenPlanStatus', status);
  }

  protected readonly rowId = (row: OperationalPlanSummary) => row.id;
  protected readonly cellText = (row: OperationalPlanSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'name':
        return row.nameAr;
      case 'meal':
        return row.mealNameAr ?? '—';
      case 'period':
        return formatDateRange(row.fromDate, row.toDate);
      case 'status':
        return enumLabel('kitchenPlanStatus', row.status);
      case 'planned':
        return count(row.figures.planned);
      case 'actual':
        return count(row.figures.actual);
      case 'open':
        return count(row.figures.open);
      case 'missed':
        return count(row.figures.missed);
      case 'execution':
        return percent(row.figures.executionPercent);
      case 'lines':
        return count(row.lineCount);
      default:
        return '';
    }
  };

  protected open(id: string): void {
    void this.router.navigate(['/kitchen/operational-plans', id]);
  }

  // ─── create ───
  private readonly seasonsRes = safeRxResource({
    params: () => ({
      kitchenId: this.scope.selectedKitchenId(),
      can: this.permissions.has(KitchenPermissions.Seasons.View),
    }),
    stream: ({ params }) =>
      params.can ? this.seasonsApi.list({ kitchenId: params.kitchenId }) : of([]),
  });
  protected readonly openSeasonOptions = computed<readonly FieldOption[]>(() => {
    const many = !this.scope.selectedKitchenId();
    return (this.seasonsRes.value() ?? [])
      .filter((s) => s.status === 'Planned' || s.status === 'Active')
      .map((s) => ({
        value: s.id,
        label: `${s.nameAr}${many && s.kitchenNameAr ? ` — ${s.kitchenNameAr}` : ''} (${enumLabel('kitchenSeasonStatus', s.status)})`,
      }));
  });

  protected readonly createOpen = signal(false);
  protected readonly form = signal<PlanForm>({
    seasonId: '',
    mealId: '',
    nameAr: '',
    plannedQty: null,
    fromDate: '',
    toDate: '',
    description: '',
  });
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  /** OP-2: the chosen meal's plan in the chosen season (the season planning read). */
  protected readonly cardRes = safeRxResource({
    params: () => ({ seasonId: this.createOpen() ? this.form().seasonId : '' }),
    stream: ({ params }) => (params.seasonId ? this.api.seasonPlanning(params.seasonId) : of(null)),
  });
  protected readonly mealCard = computed(() => {
    const mealId = this.form().mealId;
    if (!mealId) return null;
    return (
      this.cardRes.value()?.mealPlans.find((r) => r.mealPlan.mealId === mealId)?.mealPlan.figures ??
      null
    );
  });

  constructor() {
    openOnNewParam(
      () => this.canCreate(),
      () => this.seasonsRes.hasValue() || !!this.seasonsRes.error(),
      () => this.openCreate(this.presetSeason, this.presetMeal),
      ['season', 'meal'],
    );
  }

  protected patch(p: Partial<PlanForm>): void {
    this.form.update((f) => ({ ...f, ...p }));
  }

  protected openCreate(seasonId = '', mealId = ''): void {
    const fallbackSeason =
      this.seasonId() && this.openSeasonOptions().some((o) => o.value === this.seasonId())
        ? this.seasonId()
        : '';
    const active = this.openSeasonOptions().length === 1 ? this.openSeasonOptions()[0].value : '';
    this.form.set({
      seasonId: seasonId || fallbackSeason || active,
      mealId: mealId || this.mealId(),
      nameAr: '',
      plannedQty: null,
      fromDate: '',
      toDate: '',
      description: '',
    });
    this.createError.set(null);
    this.createOpen.set(true);
  }

  protected async create(): Promise<void> {
    const f = this.form();
    if (!f.seasonId || !f.mealId || !f.nameAr.trim() || !f.plannedQty || !f.fromDate || !f.toDate) {
      this.createError.set('الموسم والوجبة والاسم والكمية والفترة حقول مطلوبة.');
      return;
    }
    if (!Number.isInteger(f.plannedQty) || f.plannedQty < 1) {
      this.createError.set('الكمية المخططة عدد صحيح أكبر من صفر.');
      return;
    }
    if (f.toDate < f.fromDate) {
      this.createError.set('تاريخ النهاية في يوم البداية أو بعده.');
      return;
    }
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(
        this.api.createOperationalPlan({
          seasonId: f.seasonId,
          mealId: f.mealId,
          nameAr: f.nameAr.trim(),
          plannedQty: f.plannedQty,
          fromDate: f.fromDate,
          toDate: f.toDate,
          description: f.description.trim() || null,
        }),
      );
      this.toast.show('أُنشئت الخطة التشغيلية (مسودة) — اعتمدها لتبدأ.', 'success');
      this.createOpen.set(false);
      this.open(id);
    } catch (e) {
      this.createError.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }
}
