import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { CategorySummary, CreateCategoryCommand, UpdateCategoryRequest } from './models/inventory.model';

/**
 * M1. `/api/inventory/categories` — read verbatim from
 * `Inventory.Contracts/Categories/CategoryContracts.cs` and
 * `Inventory.Infrastructure/Endpoints/CategoryEndpoints.cs`. Categories has no dedicated
 * `ChangeStatus` permission — activate/deactivate reuses `Update`, unlike Products/Warehouses.
 */
@Injectable({ providedIn: 'root' })
export class CategoriesApiService {
  private readonly http = inject(HttpClient);

  /** `Inventory.Categories.View`. */
  list(includeInactive = false) {
    return this.http.get<readonly CategorySummary[]>('/api/inventory/categories', { params: { includeInactive } });
  }

  /** `Inventory.Categories.Create`. */
  create(command: CreateCategoryCommand) {
    return this.http.post<{ id: string }>('/api/inventory/categories', command);
  }

  /** `Inventory.Categories.Update`. A category with its own `parentCategoryId` set cannot itself
   * be chosen as a parent (server-enforced: only one level of nesting). */
  update(id: string, request: UpdateCategoryRequest) {
    return this.http.put<void>(`/api/inventory/categories/${id}`, request);
  }

  /** `Inventory.Categories.Update` (not a separate `ChangeStatus` permission here). */
  setActive(id: string, isActive: boolean) {
    return this.http.put<void>(`/api/inventory/categories/${id}/active`, { isActive });
  }
}
