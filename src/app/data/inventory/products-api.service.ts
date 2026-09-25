import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CreateProductCommand,
  MinimumStockLevelItem,
  ProductSummary,
  UpdateProductRequest,
} from './models/inventory.model';

/**
 * M1. `/api/inventory/products` — routes/DTOs read verbatim from
 * `Inventory.Contracts/Products/ProductContracts.cs` and
 * `Inventory.Infrastructure/Endpoints/ProductEndpoints.cs`.
 */
@Injectable({ providedIn: 'root' })
export class ProductsApiService {
  private readonly http = inject(HttpClient);

  /** `Inventory.Products.View`. */
  list(includeInactive = false, categoryId?: string) {
    const params: Record<string, string | boolean> = { includeInactive };
    if (categoryId) params['categoryId'] = categoryId;
    return this.http.get<readonly ProductSummary[]>('/api/inventory/products', { params });
  }

  /** `Inventory.Products.Create`. `sku` left null/blank lets the server generate one
   * (`SKU_00001` pattern). Returns `201` with `{ id }`. */
  create(command: CreateProductCommand) {
    return this.http.post<{ id: string }>('/api/inventory/products', command);
  }

  /** `Inventory.Products.Update`. `sku`/`isBatchTracked` are immutable, not part of this body. */
  update(id: string, request: UpdateProductRequest) {
    return this.http.put<void>(`/api/inventory/products/${id}`, request);
  }

  /** `Inventory.Products.ChangeStatus`. */
  setActive(id: string, isActive: boolean) {
    return this.http.put<void>(`/api/inventory/products/${id}/active`, { isActive });
  }

  /** `Inventory.Products.View`. */
  minimumStockLevels(id: string) {
    return this.http.get<readonly MinimumStockLevelItem[]>(`/api/inventory/products/${id}/minimum-stock-levels`);
  }

  /** `Inventory.Products.SetStockLevel`. Upsert — creates the row if none exists yet. */
  setMinimumStockLevel(id: string, warehouseId: string, minimumQuantity: number) {
    return this.http.put<void>(`/api/inventory/products/${id}/minimum-stock-levels/${warehouseId}`, { minimumQuantity });
  }
}
