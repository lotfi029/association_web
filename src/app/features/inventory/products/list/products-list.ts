import { UnitCreateDialog } from '@features/inventory/units/unit-create-dialog';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { ProductsApiService } from '@data/inventory/products-api.service';
import type { CreateProductCommand, ProductSummary } from '@data/inventory/models/inventory.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { ProductDrawer } from '../drawer/product-drawer';
import { wholeNumberError } from '@util/quantity';

const COLUMNS: readonly TableColumn[] = [
  { key: 'sku', label: 'الكود' },
  { key: 'nameAr', label: 'الاسم' },
  { key: 'category', label: 'التصنيف' },
  { key: 'unit', label: 'الوحدة' },
  { key: 'isBatchTracked', label: 'تتبّع بالدفعة' },
  { key: 'shelfLifeDays', label: 'مدة الصلاحية', numeric: true },
  { key: 'isActive', label: 'الحالة' },
];

interface CreateFormModel {
  nameAr: string;
  categoryId: string;
  unitOfMeasureId: string;
  isBatchTracked: boolean;
  shelfLifeDays: number | null;
  description: string;
}

const EMPTY_FORM: CreateFormModel = {
  nameAr: '',
  categoryId: '',
  unitOfMeasureId: '',
  isBatchTracked: false,
  shelfLifeDays: null,
  description: '',
};

/**
 * M1 — `/inventory/products` (prototype `vProducts`). The prototype's own table also shows a
 * "#الرصيد" (stock balance) column — dropped here since Stock doesn't exist until M5 and there is
 * no endpoint yet to populate it; recorded as a documented deviation, not silently skipped.
 */
@Component({
  selector: 'app-products-list-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsPagedTable, AmsCellTemplateDirective, ProductDrawer, UnitCreateDialog],
  templateUrl: './products-list.html',
  styleUrl: './products-list.scss',
})
export class ProductsListPage {
  private readonly api = inject(ProductsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly columns = COLUMNS;
  protected readonly drawer = drawerParam();

  protected readonly includeInactive = signal(false);
  /** CAT: the category filter; it takes the sub-categories with it unless the switch is turned off (owner decision). */
  protected readonly categoryFilter = signal('');
  protected readonly includeSubcategories = signal(true);

  protected readonly products = httpResource<readonly ProductSummary[]>(() => ({
    url: '/api/inventory/products',
    params: this.listParams(),
  }));
  private listParams(): Record<string, string | boolean> {
    const params: Record<string, string | boolean> = { includeInactive: this.includeInactive() };
    if (this.categoryFilter()) {
      params['categoryId'] = this.categoryFilter();
      params['includeSubcategories'] = this.includeSubcategories();
    }
    return params;
  }
  protected readonly items = computed(() => this.products.value() ?? []);

  /** UIA-P: the API answers the whole list, so it pages here (search and filters first) — server paging later. */
  protected readonly paging = new PagingQuery(() => [this.includeInactive(), this.categoryFilter(), this.includeSubcategories()], { total: (): number => this.items().length });
  protected readonly pageRows = computed(() => clientPage(this.items(), this.paging.page(), this.paging.pageSize()));
  /** Always `includeInactive: true`, independent of the table's own toggle — the source for
   * `ProductDrawer`'s `product` input (see that component's doc comment for why it no longer
   * fetches its own copy), so deactivating the currently-open row doesn't make its own drawer go
   * blank just because the table's filter would now hide it. */
  protected readonly allProducts = httpResource<readonly ProductSummary[]>(() => '/api/inventory/products?includeInactive=true');
  protected readonly openProduct = computed(() => (this.allProducts.value() ?? []).find((p) => p.id === this.drawer.id()) ?? null);

  /** CAT: path labels, in tree order. */
  protected readonly categoryOptions = computed<readonly FieldOption[]>(() => this.referenceStore.categoryOptions());
  protected readonly categoryFilterOptions = computed<readonly FieldOption[]>(() => [{ value: '', label: 'كل التصنيفات' }, ...this.categoryOptions()]);
  /** CAT: «+ وحدة جديدة» in the create form (`Inventory.Units.Create`). */
  protected readonly unitDialogOpen = signal(false);
  protected readonly unitOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.activeUnits().values()].map((u) => ({ value: u.id, label: u.nameAr })),
  );

  protected readonly rowId = (row: ProductSummary) => row.id;
  protected readonly cellText = (row: ProductSummary, key: string): string => {
    switch (key) {
      case 'sku':
        return row.sku;
      case 'nameAr':
        return row.nameAr;
      case 'category':
        return this.referenceStore.categoryPath(row.categoryId);
      case 'unit':
        return this.referenceStore.units().get(row.unitOfMeasureId)?.nameAr ?? '—';
      case 'isBatchTracked':
        return row.isBatchTracked ? 'نعم' : 'لا';
      case 'shelfLifeDays':
        return row.shelfLifeDays ? `${row.shelfLifeDays} يوم` : '—';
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

  /** A native `<select>` visually pre-selects its first option even when the bound model is still
   * `''` — the `(change)` event that would tell this component about it only fires once the user
   * actually picks something, which never happens on its own when there's only one option to pick
   * from. Seeding the form's `categoryId`/`unitOfMeasureId` from whatever's first in the list the
   * moment the form opens keeps the visible dropdown and the actual submitted value in sync from
   * the start, instead of silently failing required-field validation on a field that looked
   * already filled in. */
  protected openCreateForm(): void {
    this.createForm.set({
      ...EMPTY_FORM,
      categoryId: this.categoryOptions()[0]?.value ?? '',
      unitOfMeasureId: this.unitOptions()[0]?.value ?? '',
    });
    this.createError.set(null);
    this.showCreateForm.set(true);
  }

  protected updateCreateField<K extends keyof CreateFormModel>(key: K, value: CreateFormModel[K]): void {
    this.createForm.set({ ...this.createForm(), [key]: value });
  }

  protected async submitCreate(): Promise<void> {
    const f = this.createForm();
    // Falls back to the live options' first value, same reasoning as `SupplierDrawer.submitLink`'s
    // own doc comment — `categoryId`/`unitOfMeasureId` are only seeded once, when the form opens,
    // and `ReferenceStore` may still have been loading at that exact moment.
    const categoryId = f.categoryId || this.categoryOptions()[0]?.value;
    const unitOfMeasureId = f.unitOfMeasureId || this.unitOptions()[0]?.value;
    if (!f.nameAr.trim() || !categoryId || !unitOfMeasureId) {
      this.createError.set('الاسم بالعربية والتصنيف والوحدة حقول مطلوبة.');
      return;
    }
    const shelfError = f.shelfLifeDays === null ? null : wholeNumberError(f.shelfLifeDays, { label: 'مدة الصلاحية' }); // W1 (M9.5 G5)
    if (shelfError) {
      this.createError.set(shelfError);
      return;
    }
    const command: CreateProductCommand = {
      nameAr: f.nameAr.trim(),
      categoryId,
      unitOfMeasureId,
      isBatchTracked: f.isBatchTracked,
      shelfLifeDays: f.shelfLifeDays,
      description: f.description.trim() || null,
    };
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(command));
      this.toast.show('تم إنشاء الصنف.', 'success');
      this.showCreateForm.set(false);
      this.createForm.set(EMPTY_FORM);
      this.products.reload();
      this.allProducts.reload();
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }

  protected onProductSaved(): void {
    this.products.reload();
    this.allProducts.reload();
    this.referenceStore.invalidateAll();
  }
}
