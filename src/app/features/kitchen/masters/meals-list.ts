import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number as formatNumber } from '@core/format/format';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { openOnNewParam } from '@core/router/new-param';
import { KitchenMastersApiService } from '@data/kitchen/kitchen-masters-api.service';
import type { MealSummary } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import type { KpiItem } from '@ui/kpi-row/kpi-row';
import { KitchenListShell, matchesSearch, type ListChip } from '../shared/kitchen-list-shell';

const COLUMNS: readonly TableColumn[] = [
  { key: 'code', label: 'الكود' },
  { key: 'name', label: 'الوجبة' },
  { key: 'category', label: 'التصنيف' },
  { key: 'unit', label: 'الوحدة' },
  { key: 'shelfLife', label: 'الصلاحية' },
  { key: 'version', label: 'الوصفة الحالية' },
  { key: 'status', label: 'الحالة' },
  { key: 'actions', label: '' },
];

interface MealForm {
  readonly nameAr: string;
  readonly unitLabel: string;
  readonly shelfLife: number | null;
  readonly shelfLifeUnit: string;
  readonly categoryId: string;
  readonly description: string;
}

const EMPTY: MealForm = {
  nameAr: '',
  unitLabel: 'حصة',
  shelfLife: null,
  shelfLifeUnit: 'Hours',
  categoryId: '',
  description: '',
};

/**
 * KW1 (BRD §4.2 ME-1..ME-4, prototype `masters`): «الوجبات والوصفات» — `GET /api/kitchen/meals` (search, category, include
 * inactive), paged on the client. A row opens the meal page (`/kitchen/masters/meals/:id`, its recipe versions). «جديد»
 * (`?new=1`, `Kitchen.Meals.Create`) asks the name, unit and shelf life; category and description under «المزيد». Activate /
 * deactivate is `Kitchen.Meals.ChangeStatus` (an inactive meal can't be planned or requested; its batches still move, ME-4).
 */
@Component({
  selector: 'app-kitchen-meals-list',
  imports: [
    AmsButton,
    AmsEmpty,
    AmsField,
    AmsPager,
    AmsPill,
    AmsQuickCreate,
    AmsTable,
    AmsCellTemplateDirective,
    KitchenListShell,
  ],
  styleUrl: './kw-page.scss',
  template: `
    <div class="pagehead">
      <div>
        <h1>الوجبات والوصفات</h1>
        <p>
          لكل وجبة وصفات بنسخ؛ نسخة واحدة حالية تُستخدم في البنود الجديدة. النسخة المستخدمة في بند
          تُجمَّد ولا تتغير.
        </p>
      </div>
      @if (canCreate()) {
        <div class="pagehead__actions">
          <ams-button variant="primary" data-testid="kmeal-new" (click)="openCreate()"
            >وجبة جديدة</ams-button
          >
        </div>
      }
    </div>

    <app-kitchen-list-shell
      testId="kmeal"
      searchPlaceholder="ابحث باسم الوجبة أو كودها"
      [(search)]="search"
      [kpis]="kpis()"
      [chips]="chips()"
      chipsLabel="الوصفة"
      [(chip)]="chip"
      [hasFilters]="true"
      [filtersChosen]="(categoryId() ? 1 : 0) + (includeInactive() ? 1 : 0)"
      [total]="rows().length"
      unit="وجبة"
      (cleared)="categoryId.set(''); includeInactive.set(false)"
    >
      <div shellFilters class="shell-filters">
        <ams-field
          label="التصنيف"
          kind="select"
          [options]="categoryFilterOptions()"
          [value]="categoryId()"
          (valueChange)="categoryId.set($any($event) ?? '')"
        />
        <label class="check">
          <input type="checkbox" [checked]="includeInactive()" (change)="includeInactive.set($any($event.target).checked)" />
          إظهار غير النشطة
        </label>
      </div>
      @if (mealsRes.isLoading() && !mealsRes.hasValue()) {
        <div class="loading">جارٍ التحميل…</div>
      } @else if (mealsRes.error()) {
        <div class="missing" role="alert">
          تعذّر تحميل الوجبات.
          <ams-button size="sm" (click)="mealsRes.reload()">إعادة المحاولة</ams-button>
        </div>
      } @else if (rows().length === 0) {
        <ams-empty [message]="all().length ? 'لا نتائج لهذه الفلاتر.' : 'لا توجد وجبات.'" />
      } @else {
        <ams-table
          label="الوجبات"
          [stack]="true"
          [columns]="columns"
          [rows]="page().rows"
          [rowId]="rowId"
          [cellText]="cellText"
          (rowClicked)="openMeal($event.id)"
        >
          <ng-template amsCellTemplate="code" let-row
            ><span dir="ltr">{{ row.code }}</span></ng-template
          >
          <ng-template amsCellTemplate="version" let-row>
            @if (row.currentVersionCode) {
              <span dir="ltr">{{ row.currentVersionCode }}</span>
            } @else {
              <span class="muted">لا توجد وصفة حالية</span>
            }
          </ng-template>
          <ng-template amsCellTemplate="status" let-row>
            <ams-pill [variant]="row.isActive ? 'success' : 'archived'">{{
              row.isActive ? 'نشطة' : 'غير نشطة'
            }}</ams-pill>
          </ng-template>
          <ng-template amsCellTemplate="actions" let-row>
            @if (canChangeStatus()) {
              <ams-button
                variant="ghost"
                size="sm"
                [disabled]="busyId() === row.id"
                (click)="$event.stopPropagation(); toggle(row)"
              >
                {{ row.isActive ? 'إلغاء التفعيل' : 'تفعيل' }}
              </ams-button>
            }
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
      title="وجبة جديدة"
      saveLabel="إنشاء الوجبة"
      [(open)]="createOpen"
      [busy]="creating()"
      testId="kmeal-create"
      (saved)="create()"
    >
      <div class="formgrid">
        <ams-field
          label="اسم الوجبة"
          [value]="form().nameAr"
          (valueChange)="patch({ nameAr: $any($event) ?? '' })"
        />
        <ams-field
          label="الوحدة"
          hint="حصة، علبة، وجبة…"
          [value]="form().unitLabel"
          (valueChange)="patch({ unitLabel: $any($event) ?? '' })"
        />
        <ams-field
          label="مدة الصلاحية"
          kind="number"
          [step]="1"
          [minValue]="1"
          [value]="$any(form().shelfLife)"
          (valueChange)="patch({ shelfLife: $any($event) })"
        />
        <ams-field
          label="وحدة الصلاحية"
          kind="select"
          [options]="shelfLifeUnits"
          [value]="form().shelfLifeUnit"
          (valueChange)="patch({ shelfLifeUnit: $any($event) ?? 'Hours' })"
        />
      </div>
      <div qcDetails class="formgrid">
        <ams-field
          label="التصنيف"
          kind="select"
          [optional]="true"
          emptyLabel="بلا تصنيف"
          [options]="activeCategoryOptions()"
          [value]="form().categoryId"
          (valueChange)="patch({ categoryId: $any($event) ?? '' })"
        />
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
})
export class MealsList {
  private readonly api = inject(KitchenMastersApiService);
  private readonly router = inject(Router);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly columns = COLUMNS;
  protected readonly shelfLifeUnits = enumOptions('shelfLifeUnit');

  protected readonly canCreate = computed(() =>
    this.permissions.has(KitchenPermissions.Meals.Create),
  );
  protected readonly canChangeStatus = computed(() =>
    this.permissions.has(KitchenPermissions.Meals.ChangeStatus),
  );

  // ─── filters ───
  protected readonly search = signal('');
  protected readonly chip = signal('all');
  protected readonly categoryId = signal('');
  protected readonly includeInactive = signal(false);

  protected readonly categoriesRes = safeRxResource({ stream: () => this.api.categories(true) });
  protected readonly categoryFilterOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل التصنيفات' },
    ...(this.categoriesRes.value() ?? []).map((c) => ({
      value: c.id,
      label: c.isActive ? c.nameAr : `${c.nameAr} (غير نشط)`,
    })),
  ]);
  protected readonly activeCategoryOptions = computed<readonly FieldOption[]>(() =>
    (this.categoriesRes.value() ?? [])
      .filter((c) => c.isActive)
      .map((c) => ({ value: c.id, label: c.nameAr })),
  );

  protected readonly mealsRes = safeRxResource({
    params: () => ({
      categoryId: this.categoryId(),
      includeInactive: this.includeInactive(),
    }),
    stream: ({ params }) =>
      this.api.meals({
        search: null,
        categoryId: params.categoryId || null,
        includeInactive: params.includeInactive,
      }),
  });
  protected readonly all = computed<readonly MealSummary[]>(() => this.mealsRes.value() ?? []);
  protected readonly rows = computed(() =>
    this.all().filter(
      (m) =>
        (this.chip() === 'all' || (this.chip() === 'recipe') === !!m.currentVersionCode) &&
        matchesSearch(this.search(), m.nameAr, m.code, m.categoryNameAr),
    ),
  );
  protected readonly chips = computed<readonly ListChip[]>(() => {
    const known = this.mealsRes.hasValue();
    const all = this.all();
    const withRecipe = all.filter((m) => !!m.currentVersionCode).length;
    return [
      { key: 'all', label: 'الكل', count: known ? all.length : null },
      { key: 'recipe', label: 'لها وصفة حالية', count: known ? withRecipe : null },
      { key: 'noRecipe', label: 'بلا وصفة', count: known ? all.length - withRecipe : null },
    ];
  });
  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const all = this.all();
    return [
      { key: 'meals', label: 'الوجبات', value: formatNumber(all.filter((m) => m.isActive).length) },
      { key: 'noRecipe', label: 'بلا وصفة حالية', value: formatNumber(all.filter((m) => !m.currentVersionCode).length) },
      { key: 'categories', label: 'التصنيفات', value: formatNumber((this.categoriesRes.value() ?? []).filter((c) => c.isActive).length) },
    ];
  });
  protected readonly paging = new PagingQuery(
    () => [this.search(), this.chip(), this.categoryId(), this.includeInactive()],
    {
      total: () => this.rows().length,
    },
  );
  protected readonly page = computed(() =>
    clientPage(this.rows(), this.paging.page(), this.paging.pageSize()),
  );

  protected readonly rowId = (row: MealSummary) => row.id;
  protected readonly cellText = (row: MealSummary, key: string): string => {
    switch (key) {
      case 'code':
        return row.code;
      case 'name':
        return row.nameAr;
      case 'category':
        return row.categoryNameAr ?? '—';
      case 'unit':
        return row.unitLabel || '—';
      case 'shelfLife':
        return `${formatNumber(row.shelfLife)} ${enumLabel('shelfLifeUnit', row.shelfLifeUnit)}`;
      case 'version':
        return row.currentVersionCode ?? '—';
      case 'status':
        return row.isActive ? 'نشطة' : 'غير نشطة';
      default:
        return '';
    }
  };

  constructor() {
    openOnNewParam(
      () => this.canCreate(),
      () => this.categoriesRes.hasValue() || !!this.categoriesRes.error(),
      () => this.openCreate(),
    );
  }

  protected openMeal(id: string): void {
    void this.router.navigate(['/kitchen/masters/meals', id]);
  }

  // ─── activate / deactivate ───
  protected readonly busyId = signal<string | null>(null);

  protected async toggle(row: MealSummary): Promise<void> {
    this.busyId.set(row.id);
    try {
      await firstValueFrom(this.api.setMealActive(row.id, !row.isActive));
      this.toast.show(row.isActive ? 'أُلغي تفعيل الوجبة.' : 'فُعّلت الوجبة.', 'success');
      this.mealsRes.reload();
    } catch (e) {
      this.toast.show(this.text(e), 'danger');
    } finally {
      this.busyId.set(null);
    }
  }

  // ─── create ───
  protected readonly createOpen = signal(false);
  protected readonly form = signal<MealForm>(EMPTY);
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  protected patch(p: Partial<MealForm>): void {
    this.form.update((f) => ({ ...f, ...p }));
  }

  protected openCreate(): void {
    this.form.set(EMPTY);
    this.createError.set(null);
    this.createOpen.set(true);
  }

  protected async create(): Promise<void> {
    const f = this.form();
    if (!f.nameAr.trim() || !f.unitLabel.trim() || !f.shelfLife || !f.shelfLifeUnit) {
      this.createError.set('الاسم والوحدة ومدة الصلاحية ووحدتها حقول مطلوبة.');
      return;
    }
    if (!Number.isInteger(f.shelfLife) || f.shelfLife <= 0) {
      this.createError.set('مدة الصلاحية عدد صحيح أكبر من صفر.');
      return;
    }
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(
        this.api.createMeal({
          nameAr: f.nameAr.trim(),
          unitLabel: f.unitLabel.trim(),
          shelfLife: f.shelfLife,
          shelfLifeUnit: f.shelfLifeUnit,
          categoryId: f.categoryId || null,
          description: f.description.trim() || null,
        }),
      );
      this.toast.show('أُنشئت الوجبة — أضف لها وصفة.', 'success');
      this.createOpen.set(false);
      this.openMeal(id);
    } catch (e) {
      this.createError.set(this.text(e));
    } finally {
      this.creating.set(false);
    }
  }

  private text(e: unknown): string {
    return e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'حدث خطأ.';
  }
}
