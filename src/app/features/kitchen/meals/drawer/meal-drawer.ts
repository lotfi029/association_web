import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import { KitchenLookupsApiService } from '@data/kitchen/kitchen-lookups-api.service';
import { MealsApiService } from '@data/kitchen/meals-api.service';
import type { MealDetail, RecipeIngredientItem, UpdateMealRequest } from '@data/kitchen/models/meal.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { useResolvedNames } from '@data/reference/use-resolved-names';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsEntityPicker, EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsField } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';

interface InfoFormModel {
  nameAr: string;
  nameEn: string;
  yieldServings: number | null;
  shelfLifeHours: number | null;
}

interface IngredientFormModel {
  productId: string | null;
  quantityPerYield: number | null;
}

/** M6 — the meal drawer (prototype `vMeals`'s row detail, K3). No tabs — info then the recipe
 * ingredients list, matching the prototype's own single-pane meal detail. A separate `GET
 * /api/meals/{id}` fetch is legitimate here (not the drawer-staleness anti-pattern) since the
 * parent list's own `MealSummary` carries no ingredients to provide. */
@Component({
  selector: 'app-meal-drawer',
  imports: [AmsButton, AmsDrawer, AmsEntityPicker, AmsField, AmsPill],
  templateUrl: './meal-drawer.html',
  styleUrl: './meal-drawer.scss',
})
export class MealDrawer {
  private readonly api = inject(MealsApiService);
  private readonly lookups = inject(KitchenLookupsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly KitchenPermissions = KitchenPermissions;
  protected readonly referenceStore = inject(ReferenceStore);

  readonly mealId = input.required<string | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly detail = httpResource<MealDetail>(() => {
    const id = this.mealId();
    return id ? `/api/meals/${id}` : undefined;
  });

  constructor() {
    useResolvedNames(
      computed(() => [...new Set((this.detail.value()?.ingredients ?? []).map((i) => i.productId))]),
      'product',
    );
  }

  /** M9 F1/R1: see `RequestDrawer`'s identical comment — a KitchenManager/Cook adding a recipe
   * ingredient has the same empty-picker gap the request add-line form had. */
  protected readonly hasProductsView = computed(() => this.permissions.has(InventoryPermissions.Products.View));
  protected productName(productId: string): string {
    return this.referenceStore.products().get(productId)?.nameAr ?? productId;
  }

  // ─── info ─────────────────────────────────────────────────────────────────────────────────
  protected readonly editingInfo = signal(false);
  protected readonly infoForm = signal<InfoFormModel>({ nameAr: '', nameEn: '', yieldServings: null, shelfLifeHours: null });
  protected readonly savingInfo = signal(false);
  protected readonly infoError = signal<string | null>(null);
  protected readonly togglingActive = signal(false);

  protected startEditInfo(): void {
    const d = this.detail.value();
    if (!d) return;
    this.infoForm.set({ nameAr: d.nameAr, nameEn: d.nameEn ?? '', yieldServings: d.yieldServings, shelfLifeHours: d.shelfLifeHours });
    this.infoError.set(null);
    this.editingInfo.set(true);
  }

  protected updateInfoField<K extends keyof InfoFormModel>(key: K, value: InfoFormModel[K]): void {
    this.infoForm.set({ ...this.infoForm(), [key]: value });
  }

  protected async saveInfo(): Promise<void> {
    const id = this.mealId();
    if (!id) return;
    const f = this.infoForm();
    if (!f.nameAr.trim() || !f.yieldServings || !f.shelfLifeHours) {
      this.infoError.set('الاسم بالعربية وعدد الحصص وصلاحية العرض حقول مطلوبة.');
      return;
    }
    const request: UpdateMealRequest = { nameAr: f.nameAr.trim(), nameEn: f.nameEn.trim() || null, yieldServings: f.yieldServings, shelfLifeHours: f.shelfLifeHours };
    this.savingInfo.set(true);
    this.infoError.set(null);
    try {
      await firstValueFrom(this.api.update(id, request));
      this.toast.show('تم الحفظ.', 'success');
      this.editingInfo.set(false);
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.infoError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.savingInfo.set(false);
    }
  }

  protected async toggleActive(): Promise<void> {
    const id = this.mealId();
    const d = this.detail.value();
    if (!id || !d) return;
    this.togglingActive.set(true);
    try {
      await firstValueFrom(this.api.setActive(id, !d.isActive));
      this.toast.show(d.isActive ? 'تم إلغاء تفعيل الوجبة.' : 'تم تفعيل الوجبة.', 'success');
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.togglingActive.set(false);
    }
  }

  // ─── recipe ingredients ──────────────────────────────────────────────────────────────────
  protected readonly showIngredientForm = signal(false);
  protected readonly ingredientForm = signal<IngredientFormModel>({ productId: null, quantityPerYield: null });
  protected readonly addingIngredient = signal(false);
  protected readonly ingredientError = signal<string | null>(null);
  protected readonly removingIngredientId = signal<string | null>(null);
  protected readonly ingredientProductOptions = signal<readonly EntityPickerOption[]>([]);
  protected readonly ingredientProductSearching = signal(false);
  protected readonly ingredientProductLabel = signal<string | null>(null);

  protected openIngredientForm(): void {
    this.ingredientForm.set({ productId: null, quantityPerYield: null });
    this.ingredientProductLabel.set(null);
    this.ingredientProductOptions.set([]);
    this.ingredientError.set(null);
    this.showIngredientForm.set(true);
  }

  protected updateIngredientField<K extends keyof IngredientFormModel>(key: K, value: IngredientFormModel[K]): void {
    this.ingredientForm.set({ ...this.ingredientForm(), [key]: value });
  }

  protected onIngredientProductSearch(search: string): void {
    this.ingredientProductSearching.set(true);
    if (this.hasProductsView()) {
      const options = [...this.referenceStore.activeProducts().values()]
        .filter((p) => !search || p.nameAr.includes(search))
        .map((p) => ({ id: p.id, label: p.nameAr }));
      this.ingredientProductOptions.set(options);
      this.ingredientProductSearching.set(false);
      return;
    }
    firstValueFrom(this.lookups.searchProducts(search)).then(
      (rows) => {
        this.ingredientProductOptions.set(rows.map((r) => ({ id: r.id, label: r.nameAr, disabled: !r.isActive })));
        this.ingredientProductSearching.set(false);
      },
      () => this.ingredientProductSearching.set(false),
    );
  }

  protected onIngredientProductPicked(id: string | null): void {
    const label = id ? (this.ingredientProductOptions().find((o) => o.id === id)?.label ?? null) : null;
    this.updateIngredientField('productId', id);
    this.ingredientProductLabel.set(label);
  }

  protected async submitIngredient(): Promise<void> {
    const mealId = this.mealId();
    const f = this.ingredientForm();
    const productId = f.productId;
    if (!mealId || !productId || !f.quantityPerYield) {
      this.ingredientError.set('الصنف والكمية لكل حصة حقلان مطلوبان.');
      return;
    }
    this.addingIngredient.set(true);
    this.ingredientError.set(null);
    try {
      await firstValueFrom(this.api.addIngredient(mealId, { productId, quantityPerYield: f.quantityPerYield }));
      this.toast.show('تمت إضافة المكوّن.', 'success');
      this.showIngredientForm.set(false);
      this.detail.reload();
    } catch (error: unknown) {
      this.ingredientError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.addingIngredient.set(false);
    }
  }

  protected async removeIngredient(ingredient: RecipeIngredientItem): Promise<void> {
    this.removingIngredientId.set(ingredient.id);
    this.ingredientError.set(null);
    try {
      await firstValueFrom(this.api.removeIngredient(ingredient.id));
      this.toast.show('تم حذف المكوّن.', 'success');
      this.detail.reload();
    } catch (error: unknown) {
      this.ingredientError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.removingIngredientId.set(null);
    }
  }

  protected onClose(): void {
    this.editingInfo.set(false);
    this.showIngredientForm.set(false);
    this.closed.emit();
  }
}
