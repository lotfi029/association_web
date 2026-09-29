import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CreateFinanceCategoryCommand,
  FinanceCategorySummary,
  UpdateFinanceCategoryRequest,
} from './models/category.model';

/**
 * W8. `/api/finance/categories` — `Finance.Infrastructure/Endpoints/FundAccountCategoryEndpoints.cs` (`MapCategories`).
 * Reads `Finance.Categories.View`, writes `…Manage`. There is no `GET /{id}`; a system category cannot be deactivated.
 */
@Injectable({ providedIn: 'root' })
export class FinanceCategoriesApiService {
  private readonly http = inject(HttpClient);

  list(filters: { readonly direction?: string | null; readonly appliesTo?: string | null; readonly includeInactive?: boolean } = {}) {
    const params: Record<string, string | boolean> = {};
    if (filters.direction) params['direction'] = filters.direction;
    if (filters.appliesTo) params['appliesTo'] = filters.appliesTo;
    if (filters.includeInactive) params['includeInactive'] = true;
    return this.http.get<readonly FinanceCategorySummary[]>('/api/finance/categories', { params });
  }

  create(command: CreateFinanceCategoryCommand) {
    return this.http.post<{ id: string }>('/api/finance/categories', command);
  }

  update(id: string, request: UpdateFinanceCategoryRequest) {
    return this.http.put<void>(`/api/finance/categories/${id}`, request);
  }

  setActive(id: string, isActive: boolean) {
    return this.http.post<void>(`/api/finance/categories/${id}/status`, { isActive });
  }
}
