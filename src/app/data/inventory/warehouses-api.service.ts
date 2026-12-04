import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CreateWarehouseCommand,
  UpdateWarehouseRequest,
  WarehouseCategoryInput,
  WarehouseCategorySummary,
  WarehouseKeeperItem,
  WarehouseKind,
  WarehouseSummary,
} from './models/inventory.model';

/**
 * M1. `/api/inventory/warehouses` (master-data + keeper CRUD) — read verbatim from
 * `Inventory.Contracts/Warehouses/WarehouseContracts.cs` and
 * `Inventory.Infrastructure/Endpoints/WarehouseEndpoints.cs`. Keeper-candidate search
 * (`GET /keeper-candidates`) and the `mine` scope read are B1 lookups already covered by
 * `ReferenceLookupsApiService`/`ScopeStore` in `data/reference` — not duplicated here.
 */
@Injectable({ providedIn: 'root' })
export class WarehousesApiService {
  private readonly http = inject(HttpClient);

  /** `Inventory.Warehouses.View`. KS-A1 (S2): `kind` Main (default) | Kitchen | All; D12: `categoryId` narrows to one
   * category (an «outside main stock» category shows only when named or with `kind=All`). */
  list(includeInactive = false, kind?: WarehouseKind, categoryId?: string) {
    return this.http.get<readonly WarehouseSummary[]>('/api/inventory/warehouses', {
      params: { includeInactive, ...(kind ? { kind } : {}), ...(categoryId ? { categoryId } : {}) },
    });
  }

  /** D12: `Inventory.Warehouses.View`. */
  categories(includeInactive = false) {
    return this.http.get<readonly WarehouseCategorySummary[]>('/api/inventory/warehouse-categories', {
      params: { includeInactive },
    });
  }

  /** D12: `Inventory.Warehouses.Update`. The code is server-generated. */
  createCategory(input: WarehouseCategoryInput) {
    return this.http.post<{ id: string }>('/api/inventory/warehouse-categories', input);
  }

  /** D12: `Inventory.Warehouses.Update`. */
  updateCategory(id: string, input: WarehouseCategoryInput) {
    return this.http.put<void>(`/api/inventory/warehouse-categories/${id}`, input);
  }

  /** D12: `Inventory.Warehouses.Update`. */
  setCategoryActive(id: string, isActive: boolean) {
    return this.http.put<void>(`/api/inventory/warehouse-categories/${id}/active`, { isActive });
  }

  /** D12: `Inventory.Warehouses.Update`. Two rows swap their order. */
  reorderCategories(items: readonly { id: string; sortOrder: number }[]) {
    return this.http.put<void>('/api/inventory/warehouse-categories/reorder', items);
  }

  /** `Inventory.Warehouses.Create`. `code` must be unique (`WarehouseErrors.CodeTaken`). */
  create(command: CreateWarehouseCommand) {
    return this.http.post<{ id: string }>('/api/inventory/warehouses', command);
  }

  /** `Inventory.Warehouses.Update`. */
  update(id: string, request: UpdateWarehouseRequest) {
    return this.http.put<void>(`/api/inventory/warehouses/${id}`, request);
  }

  /** `Inventory.Warehouses.ChangeStatus`. */
  setActive(id: string, isActive: boolean) {
    return this.http.put<void>(`/api/inventory/warehouses/${id}/active`, { isActive });
  }

  /** INV2-S8 (D2). `Inventory.Warehouses.Update`. On: a transfer into this warehouse waits «في الطريق» until it is
   * received; off: it lands at submit. 204. */
  setRequireReceiving(id: string, requireReceiving: boolean) {
    return this.http.put<void>(`/api/inventory/warehouses/${id}/require-receiving`, {
      requireReceiving,
    });
  }

  /** `Inventory.Warehouses.AssignKeeper`. Org-wide administration — never scoped to the caller's
   * own kept warehouses, so the first keeper of a brand-new warehouse can be assigned by anyone
   * holding this permission. */
  keepers(warehouseId: string) {
    return this.http.get<readonly WarehouseKeeperItem[]>(
      `/api/inventory/warehouses/${warehouseId}/keepers`,
    );
  }

  /** `Inventory.Warehouses.AssignKeeper`. 409s with `WarehouseErrors.KeeperAlreadyAssigned` if the
   * employee already keeps this warehouse. */
  assignKeeper(warehouseId: string, employeeId: string) {
    return this.http.post<void>(`/api/inventory/warehouses/${warehouseId}/keepers`, { employeeId });
  }

  /** `Inventory.Warehouses.AssignKeeper`. 409s with `WarehouseErrors.KeeperNotAssigned` if not
   * currently a keeper. */
  removeKeeper(warehouseId: string, employeeId: string) {
    return this.http.delete<void>(`/api/inventory/warehouses/${warehouseId}/keepers/${employeeId}`);
  }
}
