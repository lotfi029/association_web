import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, EMPTY, firstValueFrom, mergeMap, Subject } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { mayBeMade, noAnswer } from '@core/errors/lost-answer';
import { money, number } from '@core/format/format';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import { KitchenMastersApiService } from '@data/kitchen/kitchen-masters-api.service';
import type { MealSummary, RecipeVersionDetail } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsListFrame, type ReadyList } from '@ui/list-frame/list-frame';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { enumLabel } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { matchesSearch } from '../shared/kitchen-list-shell';
import { MealFields, type MealForm, mealRequest, NEW_MEAL } from './meal-fields';
import { MealWindow } from './meal-window';

type ListKey = 'on' | 'off' | 'all';
const LISTS: readonly { readonly key: ListKey; readonly label: string; readonly empty: string; readonly holds: (m: MealSummary) => boolean }[] = [
  { key: 'on', label: 'نشطة', empty: 'لا توجد وجبة نشطة.', holds: (m) => m.isActive },
  { key: 'off', label: 'موقوفة', empty: 'لا توجد وجبة موقوفة.', holds: (m) => !m.isActive },
  { key: 'all', label: 'الكل', empty: 'لا توجد وجبات بعد.', holds: () => true },
];

const COLUMNS: readonly TableColumn[] = [
  { key: 'name', label: 'الوجبة', stackRole: 'main' },
  { key: 'category', label: 'التصنيف' },
  { key: 'version', label: 'الوصفة الحالية' },
  { key: 'cost', label: 'تكلفة الحصة' },
  { key: 'shelfLife', label: 'تصلح' },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
];

const RECIPES: readonly FieldOption[] = [
  { value: 'with', label: 'لها وصفة حالية' },
  { value: 'without', label: 'بلا وصفة حالية' },
];

/** The reads of costs that run at the same time. */
const COST_READS = 4;

/**
 * «الوجبات والوصفات» (association_docs#95): the meals, opening on the active ones. A row opens the meal's window
 * (`?open=<id>`), where its data and its recipe versions are; a new meal opens it too, for its recipe.
 * The list's read has no cost, so the cost of a serving is read with the current version of each meal on screen, and only for
 * who may see costs.
 */
@Component({
  selector: 'app-kitchen-meals-list',
  imports: [AmsButton, AmsCellTemplateDirective, AmsDialog, AmsField, AmsListFrame, AmsPageFrame, AmsPager, AmsPill, AmsQuickCreate, AmsTable, MealFields, MealWindow],
  template: `
    <ams-page-frame>
    <ams-list-frame
      heading="الوجبات والوصفات"
      testId="kmeal"
      searchLabel="بحث"
      searchPlaceholder="ابحث باسم الوجبة أو كودها"
      [search]="search()"
      [hasFilters]="true"
      [filtersChosen]="(category() ? 1 : 0) + (recipe() ? 1 : 0)"
      [lists]="lists()"
      [loading]="meals.isLoading()"
      [failed]="!!meals.error()"
      [rowCount]="page().rows.length"
      errorMessage="تعذّر تحميل الوجبات."
      [emptyTitle]="empty()"
      (searchTyped)="search.set($event.trim())"
      (filtersOpened)="filtersOpen.set(true)"
      (listPicked)="list.set($event)"
      (retried)="meals.reload()"
      (fitRows)="paging.fitTo($event)"
    >
      @if (canCreate()) {
        <ams-button listCreate variant="primary" (click)="startCreate()" data-testid="kmeal-new">وجبة جديدة</ams-button>
      }
      <ams-table label="الوجبات" [asList]="true" [stack]="true" [customizable]="false" [columns]="columns" [rows]="page().rows" [rowId]="rowId" [cellText]="cellText" (rowClicked)="drawer.open($event.id)">
        <ng-template amsCellTemplate="name" let-row>
          <strong class="ams-row__name" [title]="row.nameAr">{{ row.nameAr }}</strong>
          <span class="ams-row__sub"><bdi dir="ltr">{{ row.code }}</bdi></span>
        </ng-template>
        <ng-template amsCellTemplate="version" let-row>
          @if (row.currentVersionCode; as code) {
            <bdi dir="ltr">{{ code }}</bdi>
          } @else {
            <span class="muted">بلا وصفة</span>
          }
        </ng-template>
        <ng-template amsCellTemplate="cost" let-row>
          <span class="ams-cell ams-cell--whole">{{ cellText(row, 'cost') }}</span>
          @if (costOf(row)?.unpricedCount; as n) {
            <span class="ams-row__sub ams-row__sub--whole">بلا سعر: {{ number(n) }}</span>
          }
        </ng-template>
        <ng-template amsCellTemplate="status" let-row>
          <ams-pill [variant]="row.isActive ? 'success' : 'archived'">{{ cellText(row, 'status') }}</ams-pill>
        </ng-template>
      </ams-table>
      <ams-pager listPager [page]="paging.page()" [pageSize]="paging.pageSize()" [totalCount]="page().totalCount" [fitSize]="paging.fitSize()" [fitting]="paging.fitting()" (pageChanged)="paging.changed($event)" />
    </ams-list-frame>
    </ams-page-frame>

    <ams-dialog [(open)]="filtersOpen" title="تصفية" [showSave]="false" testId="kmeal-filters">
      <div class="filters">
        <ams-field label="التصنيف" kind="select" [optional]="true" emptyLabel="كل التصنيفات" [options]="categoryOptions()" [value]="category()" (valueChange)="category.set($event ?? '')" />
        <ams-field label="الوصفة" kind="select" [optional]="true" emptyLabel="الكل" [options]="recipes" [value]="recipe()" (valueChange)="recipe.set($event ?? '')" />
      </div>
    </ams-dialog>

    <ams-quick-create
      title="وجبة جديدة"
      subtitle="بعدها تضيف الوصفة في نافذة الوجبة."
      saveLabel="إنشاء الوجبة"
      formKey="meal"
      testId="kmeal-create"
      [(open)]="createOpen"
      [busy]="creating()"
      [dirty]="form() !== blank"
      (saved)="create()"
    >
      <app-meal-fields part="main" [(form)]="form" />
      <app-meal-fields qcDetails part="more" [(form)]="form" [categories]="activeCategories()" />
      @if (createError(); as e) {
        <p class="refusal" role="alert">{{ e }}</p>
      }
    </ams-quick-create>

    <app-meal-window [mealId]="drawer.id()" (closed)="closeWindow()" (changed)="reread()" (deleted)="closeWindow(); reread()" />
  `,
  styleUrl: './meal.scss',
})
export class MealsList {
  private readonly api = inject(KitchenMastersApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly drawer = drawerParam();

  protected readonly columns = COLUMNS;
  protected readonly recipes = RECIPES;
  protected readonly number = number;
  protected readonly canCreate = computed(() => this.permissions.has(KitchenPermissions.Meals.Create));
  private readonly canSeeCost = computed(() => this.permissions.has(KitchenPermissions.Costing.View));

  protected readonly list = signal<ListKey>('on');
  protected readonly search = signal('');
  protected readonly category = signal('');
  protected readonly recipe = signal('');
  protected readonly filtersOpen = signal(false);

  private readonly categories = safeRxResource({ stream: () => this.api.categories(true) });
  protected readonly categoryOptions = computed<readonly FieldOption[]>(() =>
    (this.categories.value() ?? []).map((c) => ({ value: c.id, label: c.isActive ? c.nameAr : `${c.nameAr} (غير نشط)` })),
  );
  protected readonly activeCategories = computed<readonly FieldOption[]>(() =>
    (this.categories.value() ?? []).filter((c) => c.isActive).map((c) => ({ value: c.id, label: c.nameAr })),
  );

  protected readonly meals = safeRxResource({ stream: () => this.api.meals({ includeInactive: true }) });
  private readonly filtered = computed(() =>
    (this.meals.value() ?? []).filter(
      (m) => (!this.category() || m.categoryId === this.category()) && (!this.recipe() || (this.recipe() === 'with') === !!m.currentVersionId),
    ),
  );
  protected readonly lists = computed<readonly ReadyList<ListKey>[]>(() =>
    LISTS.map(({ key, label, holds }) => ({ key, label, on: key === this.list(), count: this.meals.hasValue() ? this.filtered().filter(holds).length : null })),
  );
  private readonly picked = computed(() => LISTS.find((l) => l.key === this.list()) ?? LISTS[0]);
  private readonly shown = computed(() => this.filtered().filter((m) => this.picked().holds(m) && matchesSearch(this.search(), m.nameAr, m.code, m.categoryNameAr)));
  protected readonly empty = computed(() => (this.search() || this.category() || this.recipe() ? 'لا توجد وجبة بهذا البحث.' : this.picked().empty));
  protected readonly paging = new PagingQuery(() => [this.list(), this.category(), this.recipe(), this.search()], { total: () => this.shown().length, fit: true });
  protected readonly page = computed(() => clientPage(this.shown(), this.paging.page(), this.paging.pageSize()));

  // ─── the cost of a serving ───────────────────────────────────────────────────────────────────────────────────────────
  private readonly costs = signal<ReadonlyMap<string, RecipeVersionDetail>>(new Map());
  private readonly wanted = new Subject<string>();
  /** The versions already asked for since the list was last read; one that failed may be asked for again. */
  private readonly asked = new Set<string>();

  constructor() {
    this.wanted
      .pipe(
        mergeMap(
          (id) =>
            this.api.version(id).pipe(
              catchError(() => {
                this.asked.delete(id);
                return EMPTY;
              }),
            ),
          COST_READS,
        ),
        takeUntilDestroyed(),
      )
      .subscribe((v) => this.costs.update((all) => new Map(all).set(v.version.id, v)));
    effect(() => {
      // Not before the window is measured: the costs of rows that will not show would be read too.
      if (!this.canSeeCost() || !this.paging.sizeReady()) return;
      for (const { currentVersionId: id } of this.page().rows) {
        if (!id || this.asked.has(id)) continue;
        this.asked.add(id);
        this.wanted.next(id);
      }
    });
    openOnNewParam(
      () => this.canCreate(),
      () => true,
      () => this.startCreate(),
    );
  }

  protected costOf(m: MealSummary): RecipeVersionDetail | null {
    return (this.canSeeCost() && m.currentVersionId && this.costs().get(m.currentVersionId)) || null;
  }

  protected readonly rowId = (m: MealSummary): string => m.id;
  protected readonly cellText = (m: MealSummary, key: string): string => {
    switch (key) {
      case 'category':
        return m.categoryNameAr ?? '—';
      case 'cost':
        return money(this.costOf(m)?.costPerServing);
      case 'shelfLife':
        return `${number(m.shelfLife)} ${enumLabel('shelfLifeUnit', m.shelfLifeUnit)}`;
      case 'status':
        return m.isActive ? 'نشطة' : 'موقوفة';
      default:
        return '';
    }
  };

  /** Something was done in the window: the rows and their costs may have changed. */
  protected reread(): void {
    this.asked.clear();
    this.meals.reload();
  }

  /** The window's address holds the version too: both leave it at once. */
  protected closeWindow(): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { open: null, version: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  // ─── «وجبة جديدة» ────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly blank = NEW_MEAL;
  protected readonly createOpen = signal(false);
  protected readonly form = signal<MealForm>(NEW_MEAL);
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  protected startCreate(): void {
    this.form.set(NEW_MEAL);
    this.createError.set(null);
    this.createOpen.set(true);
  }

  protected async create(): Promise<void> {
    const request = mealRequest(this.form());
    if (typeof request === 'string') return this.createError.set(request);
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(this.api.createMeal(request));
      this.toast.show('حُفظت الوجبة. أضف وصفتها.', 'success');
      this.createOpen.set(false);
      this.list.set('on');
      this.meals.reload();
      this.drawer.open(id);
    } catch (e) {
      const unsure = noAnswer(e);
      this.createError.set(unsure ? mayBeMade('سجل الوجبة', 'قائمة الوجبات') : e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'تعذّر حفظ الوجبة.');
      if (unsure) this.reread();
    } finally {
      this.creating.set(false);
    }
  }
}
