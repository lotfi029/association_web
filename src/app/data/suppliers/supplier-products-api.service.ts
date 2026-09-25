import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { LinkSupplierProductCommand, SupplierProductItem } from './models/supplier.model';

/**
 * M2. `/api/supplier-products` — the by-product side of the catalogue (prototype `vCatalog`),
 * read verbatim from `SupplierProductContracts.cs`/`SupplierEndpoints.cs`.
 */
@Injectable({ providedIn: 'root' })
export class SupplierProductsApiService {
  private readonly http = inject(HttpClient);

  /** `Inventory.SupplierProducts.View`. Suppliers carrying this product. */
  byProduct(productId: string) {
    return this.http.get<readonly SupplierProductItem[]>(`/api/supplier-products/by-product/${productId}`);
  }

  /** `Inventory.SupplierProducts.Link`. */
  link(command: LinkSupplierProductCommand) {
    return this.http.post<{ id: string }>('/api/supplier-products', command);
  }

  /** `Inventory.SupplierProducts.Unlink`. */
  unlink(id: string) {
    return this.http.delete<void>(`/api/supplier-products/${id}`);
  }

  /** `Inventory.SupplierProducts.SetPreferred`. Sets this link preferred; the server clears any
   * other preferred link for the same product. */
  setPreferred(id: string) {
    return this.http.put<void>(`/api/supplier-products/${id}/preferred`, {});
  }
}
