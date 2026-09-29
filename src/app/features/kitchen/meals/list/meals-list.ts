import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { MealsApiService } from '@data/kitchen/meals-api.service';
import type { CreateMealCommand, MealSummary } from '@data/kitchen/models/meal.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { MealDrawer } from '../drawer/meal-drawer';
import { wholeNumberError } from '@util/quantity';

const COLUMNS: readonly TableColumn[] = [
  { key: 'code', label: 'الكود' },
  { key: 'nameAr', label: 'الاسم' },
  { key: 'yieldServings', label: 'عدد الحصص' },
  { key: 'shelfLifeHours', label: 'صلاحية العرض (ساعة)' },
  { key: 'isActive', label: 'الحالة' },
];

interface CreateFormModel {
  nameAr: string;
  nameEn: string;
  yieldServings: number | null;
  shelfLifeHours: number | null;
}

const EMPTY_FORM: CreateFormModel = { nameAr: '', nameEn: '', yieldServings: null, shelfLifeHours: null };

/** M6 — `/kitchen/meals` (prototype `vMeals`, K3). Meal CRUD plus recipe ingredients, unscoped like
 * the kitchen catalogue itself. */
@Component({
  selector: 'app-meals-list-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsTable, AmsCellTemplateDirective, MealDrawer],
  templateUrl: './meals-list.html',
  styleUrl: './meals-list.scss',
})
export class MealsListPage {
  private readonly api = inject(MealsApiService);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly KitchenPermissions = KitchenPermissions;
  protected readonly columns = COLUMNS;
  protected readonly drawer = drawerParam();

  protected readonly includeInactive = signal(false);

  protected readonly meals = httpResource<readonly MealSummary[]>(() => ({
    url: '/api/meals',
    params: { includeInactive: this.includeInactive() },
  }));
  protected readonly items = computed(() => this.meals.value() ?? []);

  protected readonly rowId = (row: MealSummary) => row.id;
  protected readonly cellText = (row: MealSummary, key: string): string => {
    switch (key) {
      case 'code':
        return row.code;
      case 'nameAr':
        return row.nameAr;
      case 'yieldServings':
        return String(row.yieldServings);
      case 'shelfLifeHours':
        return String(row.shelfLifeHours);
      case 'isActive':
        return row.isActive ? 'نشط' : 'غير نشط';
      default:
        return '';
    }
  };

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly showCreateForm = signal(false);
  protected readonly createForm = signal<CreateFormModel>(EMPTY_FORM);
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  protected updateCreateField<K extends keyof CreateFormModel>(key: K, value: CreateFormModel[K]): void {
    this.createForm.set({ ...this.createForm(), [key]: value });
  }

  protected async submitCreate(): Promise<void> {
    const f = this.createForm();
    if (!f.nameAr.trim() || !f.yieldServings || !f.shelfLifeHours) {
      this.createError.set('الاسم بالعربية وعدد الحصص وصلاحية العرض حقول مطلوبة.');
      return;
    }
    // W1 (M9.5 G5): yield and shelf life are whole numbers.
    const wholeError = wholeNumberError(f.yieldServings, { label: 'عدد الحصص' }) ?? wholeNumberError(f.shelfLifeHours, { label: 'صلاحية العرض' });
    if (wholeError) {
      this.createError.set(wholeError);
      return;
    }
    const command: CreateMealCommand = {
      nameAr: f.nameAr.trim(),
      nameEn: f.nameEn.trim() || null,
      yieldServings: f.yieldServings,
      shelfLifeHours: f.shelfLifeHours,
    };
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(command));
      this.toast.show('تم إنشاء الوجبة.', 'success');
      this.showCreateForm.set(false);
      this.createForm.set(EMPTY_FORM);
      this.meals.reload();
      this.referenceStore.invalidateAll();
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }

  protected onMealSaved(): void {
    this.meals.reload();
    // M9 F17: a meal name/status/recipe change must invalidate `ReferenceStore`'s own cache too.
    this.referenceStore.invalidateAll();
  }
}
