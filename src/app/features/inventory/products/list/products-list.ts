import { ProductCreateDialog } from '@features/inventory/products/product-create-dialog';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { Component, computed, inject, signal } from '@angular/core';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { ProductsApiService } from '@data/inventory/products-api.service';
import type { ProductSummary } from '@data/inventory/models/inventory.model';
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
import { safeHttpResource } from '@util/safe-resource';

const COLUMNS: readonly TableColumn[] = [
  { key: 'sku', label: 'الكود' },
  { key: 'nameAr', label: 'الاسم' },
  { key: 'category', label: 'التصنيف' },
  { key: 'unit', label: 'الوحدة الافتراضية' },
  { key: 'isBatchTracked', label: 'تتبّع بالدفعة' },
  { key: 'shelfLifeDays', label: 'مدة الصلاحية', numeric: true },
  { key: 'isActive', label: 'الحالة' },
];

/**
 * M1 — `/inventory/products` (prototype `vProducts`). The prototype's own table also shows a
 * "#الرصيد" (stock balance) column — dropped here since Stock doesn't exist until M5 and there is
 * no endpoint yet to populate it; recorded as a documented deviation, not silently skipped.
 */
@Component({
  selector: 'app-products-list-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsPagedTable, AmsCellTemplateDirective, ProductDrawer, ProductCreateDialog],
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

  protected readonly products = safeHttpResource<readonly ProductSummary[]>(() => ({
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
  protected readonly allProducts = safeHttpResource<readonly ProductSummary[]>(() => '/api/inventory/products?includeInactive=true');
  protected readonly openProduct = computed(() => (this.allProducts.value() ?? []).find((p) => p.id === this.drawer.id()) ?? null);

  /** CAT: path labels, in tree order. */
  protected readonly categoryOptions = computed<readonly FieldOption[]>(() => this.referenceStore.categoryOptions());
  protected readonly categoryFilterOptions = computed<readonly FieldOption[]>(() => [{ value: '', label: 'كل التصنيفات' }, ...this.categoryOptions()]);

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
        return (row.unitOfMeasureId && this.referenceStore.units().get(row.unitOfMeasureId)?.nameAr) || '—';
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
  /** CAT-2: «صنف جديد» is the shared `app-product-create-dialog` (also opened from a stock entry line). */
  protected readonly createOpen = signal(false);

  protected onCreated(id: string): void {
    this.products.reload();
    this.allProducts.reload();
    this.drawer.open(id);
  }

  protected onProductSaved(): void {
    this.products.reload();
    this.allProducts.reload();
    this.referenceStore.invalidateProducts(); // RVF: only what changed (invalidateAll reset the whole session mid-form)
  }
}
