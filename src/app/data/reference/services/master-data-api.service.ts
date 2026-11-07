import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  BeneficiarySummary,
  CategorySummary,
  KitchenSummary,
  MealSummary,
  ProductSummary,
  SupplierSummary,
  UnitOfMeasureSummary,
  WarehouseSummary,
} from '../models/master-data.model';
import type { ReferenceBatchPage } from '../models/reference.model';

/**
 * M0. The already-live "whole list" endpoints `reference-store.ts` reads when the caller holds
 * the entity's own real `*.View` permission (as opposed to a Kitchen-scoped B1 lookup). Routes and
 * query parameters read verbatim from each module's own `*Endpoints.cs` `MapGet("/")` handler —
 * confirmed against `accosiation_api`'s `master` branch (already merged past `kitchen`), not a
 * guess: `/api/inventory/units-of-measure` in particular is NOT `/api/inventory/units` (the plan
 * prose's own shorthand) — the real route has the longer segment.
 */
@Injectable({ providedIn: 'root' })
export class MasterDataApiService {
  private readonly http = inject(HttpClient);

  /** `Inventory.Products.View`. */
  /** W1 (M9.5 G7). `Inventory.Batches.View` or `Kitchen.Store.View`. One page (≤ 200) of the batches that moved through
   * `warehouseId` (every warehouse in scope when omitted). No product/ids filter exists — the caller pages through. */
  batchesPage(warehouseId: string | null, page: number, pageSize = 200) {
    const params: Record<string, string | number> = { page, pageSize };
    if (warehouseId) params['warehouseId'] = warehouseId;
    return this.http.get<ReferenceBatchPage>('/api/inventory/batches', { params });
  }

  products(includeInactive = false) {
    return this.http.get<readonly ProductSummary[]>('/api/inventory/products', { params: { includeInactive } });
  }

  /** `Inventory.Categories.View`. */
  categories(includeInactive = false) {
    return this.http.get<readonly CategorySummary[]>('/api/inventory/categories', { params: { includeInactive } });
  }

  /** `Inventory.Units.View`. Route is `units-of-measure`, not `units`. */
  unitsOfMeasure(includeInactive = false) {
    return this.http.get<readonly UnitOfMeasureSummary[]>('/api/inventory/units-of-measure', {
      params: { includeInactive },
    });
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
    return this.http.get<readonly MealSummary[]>('/api/meals', { params: { includeInactive } });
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
