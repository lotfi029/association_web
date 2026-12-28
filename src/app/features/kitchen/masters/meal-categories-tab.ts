import { HttpErrorResponse } from '@angular/common/http';
import { Component, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import type { AsksBeforeLeaving } from '@core/router/leave-guard';
import { KitchenMastersApiService } from '@data/kitchen/kitchen-masters-api.service';
import type { MealCategoryItem } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { KitchenDeleteDialog } from '../shared/kitchen-delete-dialog';
import { activeMatch, countBy, matchesSearch } from '../shared/kitchen-list-shell';

const COLUMNS: readonly TableColumn[] = [
  { key: 'name', label: 'التصنيف', stackRole: 'main' },
  { key: 'meals', label: 'الوجبات' },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
];
const ACTIONS: TableColumn = { key: 'actions', label: 'إجراءات', stackRole: 'action' };

const STATES: readonly FieldOption[] = [
  { value: 'active', label: 'نشط' },
  { value: 'inactive', label: 'غير نشط' },
];

/**
 * «تصنيفات الوجبات» (association_docs#101): the categories (inactive included), each with how many meals hold it. A row opens its
 * window. Adding, renaming and stopping need `Kitchen.Meals.Update` (the API's gate for every category write); deleting needs
 * `Kitchen.Meals.Delete` and goes through the one kitchen delete dialog. A stopped category stays on the meals that hold it.
 */
@Component({
  selector: 'app-kitchen-meal-categories-tab',
  imports: [AmsButton, AmsCellTemplateDirective, AmsField, AmsLeaveConfirm, AmsListFrame, AmsPageFrame, AmsPager, AmsPill, AmsQuickCreate, AmsTable, KitchenDeleteDialog],
  styleUrl: '../settings/section-list.scss',
  template: `
    <ams-page-frame>
    <ams-list-frame
      heading="تصنيفات الوجبات"
      testId="kcat"
      searchLabel="بحث"
      searchPlaceholder="ابحث باسم التصنيف"
      [search]="search()"
      [loading]="res.isLoading()"
      [failed]="!!res.error()"
      [rowCount]="page().rows.length"
      errorMessage="تعذّر تحميل التصنيفات."
      [emptyTitle]="all().length ? 'لا نتائج للبحث.' : 'لا توجد تصنيفات بعد.'"
      (searchTyped)="search.set($event)"
      (retried)="res.reload()"
      (fitRows)="paging.fitTo($event)"
    >
      <span listSummary>تُجمع بها الوجبات في القوائم والتقارير. غير النشط يبقى على وجباته ولا يُختار لوجبة جديدة.</span>
      <ams-field listActions kind="select" aria-label="الحالة" [optional]="true" emptyLabel="كل الحالات" [options]="states" [value]="state()" (valueChange)="state.set($event ?? '')" data-testid="kcat-state" />
      @if (canEdit()) {
        <ams-button listCreate variant="primary" data-testid="kcat-new" (click)="openForm(null)">تصنيف جديد</ams-button>
      }
      <ams-table
        label="تصنيفات الوجبات"
        [asList]="true"
        [stack]="true"
        [customizable]="false"
        [columns]="columns()"
        [rows]="page().rows"
        [rowId]="rowId"
        [cellText]="cellText"
        [interactiveRows]="canEdit()"
        (rowClicked)="openForm($event)"
      >
        <ng-template amsCellTemplate="name" let-row><strong class="ams-row__name" [title]="row.nameAr">{{ row.nameAr }}</strong></ng-template>
        <ng-template amsCellTemplate="status" let-row>
          <ams-pill [variant]="row.isActive ? 'success' : 'archived'">{{ cellText(row, 'status') }}</ams-pill>
        </ng-template>
        <ng-template amsCellTemplate="actions" let-row>
          @if (canEdit()) {
            <ams-button variant="ghost" size="sm" (click)="openForm(row)">تعديل</ams-button>
            <ams-button variant="ghost" size="sm" [disabled]="busyId() === row.id" (click)="toggle(row)">{{ row.isActive ? 'إلغاء التفعيل' : 'تفعيل' }}</ams-button>
          }
          @if (canDelete()) {
            <ams-button variant="ghost" size="sm" (click)="askDelete(row)">حذف</ams-button>
          }
        </ng-template>
      </ams-table>
      <ams-pager listPager [page]="paging.page()" [pageSize]="paging.pageSize()" [totalCount]="page().totalCount" [fitSize]="paging.fitSize()" [fitting]="paging.fitting()" (pageChanged)="paging.changed($event)" />
    </ams-list-frame>
    </ams-page-frame>

    <ams-quick-create
      [title]="editing() ? 'تعديل التصنيف' : 'تصنيف جديد'"
      saveLabel="حفظ التصنيف"
      formKey="meal-category"
      testId="kcat-form"
      [showMore]="false"
      [(open)]="formOpen"
      [busy]="saving()"
      [dirty]="typed()"
      (saved)="save()"
    >
      <ams-field label="اسم التصنيف" [value]="name()" (valueChange)="name.set($event ?? '')" />
      @if (formError(); as e) {
        <p class="refusal" role="alert">{{ e }}</p>
      }
    </ams-quick-create>

    <app-kitchen-delete-dialog kind="category" [id]="deleting()?.id ?? null" [label]="'التصنيف ' + (deleting()?.nameAr ?? '')" (deleted)="res.reload()" />
    <ams-leave-confirm />
  `,
})
export class MealCategoriesTab implements AsksBeforeLeaving {
  private readonly api = inject(KitchenMastersApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  private readonly injector = inject(Injector);

  protected readonly canEdit = computed(() => this.permissions.has(KitchenPermissions.Meals.Update));
  protected readonly canDelete = computed(() => KitchenDeleteDialog.allowed(this.permissions, 'category'));
  protected readonly columns = computed(() => (this.canEdit() || this.canDelete() ? [...COLUMNS, ACTIONS] : COLUMNS));
  protected readonly states = STATES;

  protected readonly res = safeRxResource({ stream: () => this.api.categories(true) });
  /** A category carries no count: the meals are read for it, with the same permission. */
  private readonly meals = safeRxResource({ stream: () => this.api.meals({ includeInactive: true }) });
  private readonly mealsIn = computed(() => {
    const meals = this.meals.value();
    return meals ? countBy(meals, (m) => m.categoryId ?? '') : null;
  });

  protected readonly search = signal('');
  protected readonly state = signal('');
  protected readonly all = computed<readonly MealCategoryItem[]>(() =>
    [...(this.res.value() ?? [])].sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.nameAr.localeCompare(b.nameAr, 'ar')),
  );
  private readonly rows = computed(() => this.all().filter((c) => activeMatch(this.state() || 'all', c.isActive) && matchesSearch(this.search().trim(), c.nameAr)));
  protected readonly paging = new PagingQuery(() => [this.search(), this.state()], { total: () => this.rows().length, fit: true });
  protected readonly page = computed(() => clientPage(this.rows(), this.paging.page(), this.paging.pageSize()));

  protected readonly rowId = (c: MealCategoryItem): string => c.id;
  protected readonly cellText = (c: MealCategoryItem, key: string): string => {
    switch (key) {
      case 'meals': {
        const counts = this.mealsIn();
        return counts ? number(counts[c.id] ?? 0) : '—';
      }
      case 'status':
        return c.isActive ? 'نشط' : 'غير نشط';
      default:
        return '';
    }
  };

  // ─── the window ──────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly formOpen = signal(false);
  protected readonly editing = signal<MealCategoryItem | null>(null);
  protected readonly name = signal('');
  protected readonly typed = computed(() => this.name().trim() !== (this.editing()?.nameAr ?? ''));
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);

  protected openForm(c: MealCategoryItem | null): void {
    this.editing.set(c);
    this.name.set(c?.nameAr ?? '');
    this.formError.set(null);
    this.formOpen.set(true);
  }

  protected async save(): Promise<void> {
    const nameAr = this.name().trim();
    if (!nameAr) return this.formError.set('اسم التصنيف مطلوب.');
    const c = this.editing();
    this.saving.set(true);
    this.formError.set(null);
    try {
      if (c) await firstValueFrom(this.api.updateCategory(c.id, { nameAr }));
      else await firstValueFrom(this.api.createCategory({ nameAr }));
      this.toast.show(c ? 'حُفظ التصنيف.' : 'أُضيف التصنيف.', 'success');
      this.formOpen.set(false);
      this.res.reload();
    } catch (e) {
      this.formError.set(this.text(e));
    } finally {
      this.saving.set(false);
    }
  }

  private readonly leave = viewChild.required(AmsLeaveConfirm);

  /** The route's `leaveGuard` asks here, about the open window. */
  mayLeave(): boolean | Promise<boolean> {
    return this.leave().mayLeave({ saving: this.saving(), changed: this.formOpen() && this.typed() });
  }

  // ─── a row's other actions ───────────────────────────────────────────────────────────────────────────────────────────
  protected readonly busyId = signal<string | null>(null);
  protected readonly deleting = signal<MealCategoryItem | null>(null);
  private readonly dialog = viewChild(KitchenDeleteDialog);

  protected async toggle(c: MealCategoryItem): Promise<void> {
    this.busyId.set(c.id);
    try {
      await firstValueFrom(this.api.setCategoryActive(c.id, !c.isActive));
      this.res.reload();
    } catch (e) {
      this.toast.show(this.text(e), 'danger');
    } finally {
      this.busyId.set(null);
    }
  }

  protected askDelete(c: MealCategoryItem): void {
    this.deleting.set(c);
    // The dialog reads its id input on the next render; start it after that.
    afterNextRender(() => void this.dialog()?.start(), { injector: this.injector });
  }

  private text(e: unknown): string {
    return e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'حدث خطأ.';
  }
}
