import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs';
import type {
  BeneficiarySummary,
  CategorySummary,
  ItemGroupSummary,
  ItemSummary,
  KitchenSummary,
  MealSummary,
  SupplierSummary,
  UnitOfMeasureSummary,
  WarehouseSummary,
} from '../models/master-data.model';

/**
 * M0. The "whole list" endpoints `reference-store.ts` reads when the caller holds the entity's own `*.View` permission
 * (as opposed to a Kitchen-scoped B1 lookup). INV3-W1: items, item groups and units read the V3 routes
 * (`/api/inventory/items`, `/item-groups`, `/uoms`); there are no batches any more.
 */
@Injectable({ providedIn: 'root' })
export class MasterDataApiService {
  private readonly http = inject(HttpClient);

  /** `Inventory.Products.View`. Every item (plain, template, variant), inactive included - the names never filter. */
  items(includeInactive = false) {
    return this.http.get<readonly ItemSummary[]>('/api/inventory/items', { params: { includeInactive } });
  }

  /** INV3-W AF-2: `?ids=` (≤ 200; the store chunks at 150) - inactive items and templates come back too. */
  itemsByIds(ids: readonly string[]) {
    return this.http.get<readonly ItemSummary[]>('/api/inventory/items', { params: { ids: [...ids] } });
  }

  /** `Inventory.Categories.View` - the V3 item groups, mapped onto the CAT tree shape (WC5: ≤ 5 levels). */
  categories(includeInactive = false) {
    return this.http
      .get<readonly ItemGroupSummary[]>('/api/inventory/item-groups', { params: { includeInactive } })
      .pipe(map((rows) => rows.map(toCategory)));
  }

  /** `Inventory.Units.View`, `StockEntries.View` or `StockCounts.View` (API V3 `/uoms`). */
  unitsOfMeasure(includeInactive = false) {
    return this.http.get<readonly UnitOfMeasureSummary[]>('/api/inventory/uoms', { params: { includeInactive } });
  }

  /** `Inventory.Warehouses.View`. `kind` Main (the API default) | Kitchen | All (INV2-S8: the reference names). */
  warehouses(includeInactive = false, kind?: 'Main' | 'Kitchen' | 'All') {
    return this.http.get<readonly WarehouseSummary[]>('/api/inventory/warehouses', { params: { includeInactive, ...(kind ? { kind } : {}) } });
  }

  /** `Kitchen.Kitchens.View`. */
  kitchens(includeInactive = false) {
    return this.http.get<readonly KitchenSummary[]>('/api/kitchens', { params: { includeInactive } });
  }

  /** `Kitchen.Meals.View`. */
  meals(includeInactive = false) {
    return this.http.get<readonly MealSummary[]>('/api/kitchen/meals', { params: { includeInactive } });
  }

  /** `Inventory.Suppliers.View` (permission string kept its `Inventory.` prefix after
   * split-sup-ben; the route itself moved to `/api/suppliers`). */
  suppliers(includeInactive = false) {
    return this.http.get<readonly SupplierSummary[]>('/api/suppliers', { params: { includeInactive } });
  }

  /** `Inventory.Beneficiaries.View` (same split-sup-ben carry-over as suppliers; route is
   * `/api/families`). */
  beneficiaries(includeInactive = false, searchText?: string) {
    const params: Record<string, string | boolean> = { includeInactive };
    if (searchText) params['searchText'] = searchText;
    return this.http.get<readonly BeneficiarySummary[]>('/api/families', { params });
  }
}

/** The V3 item group as the CAT tree reads it (`parentId` → `parentCategoryId`). */
export function toCategory(row: ItemGroupSummary): CategorySummary {
  return { id: row.id, nameAr: row.nameAr, parentCategoryId: row.parentId, isActive: row.isActive, level: row.level, pathAr: row.pathAr, code: row.code, sortOrder: row.sortOrder };
}
