import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenMastersApiService } from '@data/kitchen/kitchen-masters-api.service';
import type { MealCategoryItem } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsField } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { KitchenDeleteDialog } from '../shared/kitchen-delete-dialog';
import { KitchenListShell, activeChips, activeMatch, matchesSearch } from '../shared/kitchen-list-shell';

/**
 * KW1 (BRD §4.2 ME-2): «تصنيفات الوجبات» — a lookup (`/api/kitchen/meal-categories`, inactive included). Add, rename and
 * activate are `Kitchen.Meals.Update` (the API's gate for every category write); delete is `Kitchen.Meals.Delete` through the
 * one kitchen delete dialog (kind `category`). An inactive category stays on the meals that hold it.
 */
@Component({
  selector: 'app-kitchen-meal-categories-tab',
  imports: [KitchenListShell, AmsButton, AmsField, AmsPill, AmsQuickCreate, KitchenDeleteDialog],
  styleUrl: './kw-page.scss',
  template: `
    <div class="pagehead">
      <div>
        <h1>تصنيفات الوجبات</h1>
        <p>
          تصنيف الوجبة لتجميعها في القوائم والتقارير. التصنيف غير النشط يبقى على وجباته ولا يُختار
          لوجبة جديدة.
        </p>
      </div>
      @if (canEdit()) {
        <div class="pagehead__actions">
          <ams-button variant="primary" data-testid="kcat-new" (click)="openForm(null)"
            >تصنيف جديد</ams-button
          >
        </div>
      }
    </div>

    <app-kitchen-list-shell
      testId="kcat"
      searchPlaceholder="ابحث باسم التصنيف"
      [(search)]="search"
      [chips]="chips()"
      chipsLabel="التفعيل"
      [(chip)]="chip"
      [total]="rows().length"
      unit="تصنيف"
    >
      @if (res.isLoading() && !res.hasValue()) {
        <div class="loading">جارٍ التحميل…</div>
      } @else if (res.error()) {
        <div class="missing" role="alert">
          تعذّر تحميل التصنيفات.
          <ams-button size="sm" (click)="res.reload()">إعادة المحاولة</ams-button>
        </div>
      } @else {
        <div class="rows">
          @for (c of rows(); track c.id) {
            <div class="row" data-testid="kcat-row">
              <div>
                <b>{{ c.nameAr }}</b>
              </div>
              <div class="end">
                <ams-pill [variant]="c.isActive ? 'success' : 'archived'">{{
                  c.isActive ? 'نشط' : 'غير نشط'
                }}</ams-pill>
                @if (canEdit()) {
                  <ams-button variant="ghost" size="sm" (click)="openForm(c)">تعديل</ams-button>
                  <ams-button
                    variant="ghost"
                    size="sm"
                    [disabled]="busyId() === c.id"
                    (click)="toggle(c)"
                  >
                    {{ c.isActive ? 'إلغاء التفعيل' : 'تفعيل' }}
                  </ams-button>
                }
                @if (canDelete()) {
                  <ams-button variant="ghost" size="sm" (click)="askDelete(c)">حذف</ams-button>
                }
              </div>
            </div>
          } @empty {
            <p class="empty-note">{{ all().length ? 'لا نتائج لهذه الفلاتر.' : 'لا توجد تصنيفات.' }}</p>
          }
        </div>
      }
    </app-kitchen-list-shell>

    <ams-quick-create
      [title]="editing() ? 'تعديل التصنيف' : 'تصنيف جديد'"
      saveLabel="حفظ"
      [showMore]="false"
      [(open)]="formOpen"
      [busy]="saving()"
      testId="kcat-form"
      (saved)="save()"
    >
      <ams-field
        label="اسم التصنيف"
        [value]="name()"
        (valueChange)="name.set($any($event) ?? '')"
      />
      @if (formError(); as e) {
        <p class="inline-error" role="alert">{{ e }}</p>
      }
    </ams-quick-create>

    <app-kitchen-delete-dialog
      kind="category"
      [id]="deleting()?.id ?? null"
      [label]="'التصنيف ' + (deleting()?.nameAr ?? '')"
      (deleted)="res.reload()"
    />
  `,
})
export class MealCategoriesTab {
  private readonly api = inject(KitchenMastersApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);

  protected readonly canEdit = computed(() =>
    this.permissions.has(KitchenPermissions.Meals.Update),
  );
  protected readonly canDelete = computed(() =>
    KitchenDeleteDialog.allowed(this.permissions, 'category'),
  );

  protected readonly res = safeRxResource({ stream: () => this.api.categories(true) });
  protected readonly search = signal('');
  protected readonly chip = signal('all');
  protected readonly chips = computed(() => activeChips(this.res.hasValue() ? this.all() : null, this.chip()));
  protected readonly rows = computed(() =>
    this.all().filter((c) => activeMatch(this.chip(), c.isActive) && matchesSearch(this.search(), c.nameAr)),
  );
  protected readonly all = computed<readonly MealCategoryItem[]>(() =>
    [...(this.res.value() ?? [])].sort(
      (a, b) => Number(b.isActive) - Number(a.isActive) || a.nameAr.localeCompare(b.nameAr, 'ar'),
    ),
  );

  protected readonly formOpen = signal(false);
  protected readonly editing = signal<MealCategoryItem | null>(null);
  protected readonly name = signal('');
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly busyId = signal<string | null>(null);
  protected readonly deleting = signal<MealCategoryItem | null>(null);

  protected openForm(c: MealCategoryItem | null): void {
    this.editing.set(c);
    this.name.set(c?.nameAr ?? '');
    this.formError.set(null);
    this.formOpen.set(true);
  }

  protected async save(): Promise<void> {
    const nameAr = this.name().trim();
    if (!nameAr) {
      this.formError.set('اسم التصنيف مطلوب.');
      return;
    }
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

  private readonly injector = inject(Injector);
  private readonly dialog = viewChild(KitchenDeleteDialog);

  private text(e: unknown): string {
    return e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'حدث خطأ.';
  }
}
