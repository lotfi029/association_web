import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { CategoriesApiService } from '@data/inventory/categories-api.service';
import { UnitsApiService } from '@data/inventory/units-api.service';
import type {
  CategorySummary,
  CreateCategoryCommand,
  CreateUnitOfMeasureCommand,
  UnitOfMeasureSummary,
} from '@data/inventory/models/inventory.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';

interface CategoryFormModel {
  nameAr: string;
  nameEn: string;
  parentCategoryId: string;
}

const EMPTY_CATEGORY_FORM: CategoryFormModel = { nameAr: '', nameEn: '', parentCategoryId: '' };

interface UnitFormModel {
  nameAr: string;
  nameEn: string;
  symbol: string;
  allowsFractions: boolean;
}

const EMPTY_UNIT_FORM: UnitFormModel = { nameAr: '', nameEn: '', symbol: '', allowsFractions: false };

/** M1 — `/inventory/categories-units` (prototype `vCatsUnits`): two half-cards, categories and
 * units of measure, each with an inline add-form and a per-row activate/deactivate toggle.
 * Categories allow exactly one level of nesting — a category that already has a
 * `parentCategoryId` cannot itself be offered as a parent (server-enforced; this screen also
 * excludes it client-side so the mistake is never round-tripped to a 400). */
@Component({
  selector: 'app-categories-units-page',
  imports: [AmsButton, AmsCard, AmsField, AmsPill],
  templateUrl: './categories-units-page.html',
  styleUrl: './categories-units-page.scss',
})
export class CategoriesUnitsPage {
  private readonly categoriesApi = inject(CategoriesApiService);
  private readonly unitsApi = inject(UnitsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);

  protected readonly categories = httpResource<readonly CategorySummary[]>(() => '/api/inventory/categories?includeInactive=true');
  /** M9 F8/R13: the route's own `canMatch` only requires `Categories.View`, so a caller without
   * the separate `Units.View` permission could otherwise reach this page and 403 on the units
   * card. Gated here (and on the card itself in the template) rather than adding a second route. */
  protected readonly hasUnitsView = computed(() => this.permissions.has(InventoryPermissions.Units.View));
  protected readonly units = httpResource<readonly UnitOfMeasureSummary[]>(() =>
    this.hasUnitsView() ? '/api/inventory/units-of-measure?includeInactive=true' : undefined,
  );

  protected readonly categoryItems = computed(() => this.categories.value() ?? []);
  protected readonly unitItems = computed(() => this.units.value() ?? []);

  protected readonly topLevelCategoryOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'بلا (تصنيف رئيسي)' },
    ...this.categoryItems()
      .filter((c) => c.parentCategoryId === null)
      .map((c) => ({ value: c.id, label: c.nameAr })),
  ]);

  protected parentLabel(parentCategoryId: string | null): string | null {
    if (!parentCategoryId) return null;
    return this.categoryItems().find((c) => c.id === parentCategoryId)?.nameAr ?? null;
  }

  // ─── categories ───────────────────────────────────────────────────────────────────────────
  protected readonly showCategoryForm = signal(false);
  protected readonly categoryForm = signal<CategoryFormModel>(EMPTY_CATEGORY_FORM);
  protected readonly savingCategory = signal(false);
  protected readonly categoryError = signal<string | null>(null);
  protected readonly togglingCategoryId = signal<string | null>(null);

  protected updateCategoryField<K extends keyof CategoryFormModel>(key: K, value: CategoryFormModel[K]): void {
    this.categoryForm.set({ ...this.categoryForm(), [key]: value });
  }

  protected async submitCategory(): Promise<void> {
    const f = this.categoryForm();
    if (!f.nameAr.trim()) {
      this.categoryError.set('الاسم بالعربية مطلوب.');
      return;
    }
    const command: CreateCategoryCommand = {
      nameAr: f.nameAr.trim(),
      nameEn: f.nameEn.trim() || null,
      parentCategoryId: f.parentCategoryId || null,
    };
    this.savingCategory.set(true);
    this.categoryError.set(null);
    try {
      await firstValueFrom(this.categoriesApi.create(command));
      this.toast.show('تم إضافة التصنيف.', 'success');
      this.showCategoryForm.set(false);
      this.categoryForm.set(EMPTY_CATEGORY_FORM);
      this.categories.reload();
      this.referenceStore.invalidateAll();
    } catch (error: unknown) {
      this.categoryError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.savingCategory.set(false);
    }
  }

  protected async toggleCategoryActive(category: CategorySummary): Promise<void> {
    this.togglingCategoryId.set(category.id);
    try {
      await firstValueFrom(this.categoriesApi.setActive(category.id, !category.isActive));
      this.categories.reload();
      this.referenceStore.invalidateAll();
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.togglingCategoryId.set(null);
    }
  }

  // ─── units ────────────────────────────────────────────────────────────────────────────────
  protected readonly showUnitForm = signal(false);
  protected readonly unitForm = signal<UnitFormModel>(EMPTY_UNIT_FORM);
  protected readonly savingUnit = signal(false);
  protected readonly unitError = signal<string | null>(null);
  protected readonly togglingUnitId = signal<string | null>(null);

  protected updateUnitField<K extends keyof UnitFormModel>(key: K, value: UnitFormModel[K]): void {
    this.unitForm.set({ ...this.unitForm(), [key]: value });
  }

  protected async submitUnit(): Promise<void> {
    const f = this.unitForm();
    if (!f.nameAr.trim()) {
      this.unitError.set('الاسم بالعربية مطلوب.');
      return;
    }
    const command: CreateUnitOfMeasureCommand = {
      nameAr: f.nameAr.trim(),
      nameEn: f.nameEn.trim() || null,
      symbol: f.symbol.trim() || null,
      allowsFractions: f.allowsFractions,
    };
    this.savingUnit.set(true);
    this.unitError.set(null);
    try {
      await firstValueFrom(this.unitsApi.create(command));
      this.toast.show('تمت إضافة الوحدة.', 'success');
      this.showUnitForm.set(false);
      this.unitForm.set(EMPTY_UNIT_FORM);
      this.units.reload();
      this.referenceStore.invalidateAll();
    } catch (error: unknown) {
      this.unitError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.savingUnit.set(false);
    }
  }

  protected async toggleUnitActive(unit: UnitOfMeasureSummary): Promise<void> {
    this.togglingUnitId.set(unit.id);
    try {
      await firstValueFrom(this.unitsApi.setActive(unit.id, !unit.isActive));
      this.units.reload();
      this.referenceStore.invalidateAll();
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.togglingUnitId.set(null);
    }
  }
}
