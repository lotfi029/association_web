import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CreateWarehouseCommand,
  UpdateWarehouseRequest,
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

  /** `Inventory.Warehouses.View`. KS-A1 (S2): `kind` Main (default) | Kitchen | All; `kitchenId` narrows to one kitchen's stores. */
  list(includeInactive = false, kind?: WarehouseKind, kitchenId?: string) {
    return this.http.get<readonly WarehouseSummary[]>('/api/inventory/warehouses', {
      params: { includeInactive, ...(kind ? { kind } : {}), ...(kitchenId ? { kitchenId } : {}) },
    });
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
