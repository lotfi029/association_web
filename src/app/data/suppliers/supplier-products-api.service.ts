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

  /** `Inventory.SupplierProducts.Link`. `201 Created` with `{ id }`; never preferred on creation;
   * `409 SupplierProduct.AlreadyLinked` when an active link for the same pair already exists. */
  link(command: LinkSupplierProductCommand) {
    return this.http.post<{ id: string }>('/api/supplier-products', command);
  }

  /** `Inventory.SupplierProducts.Unlink`. A soft delete server-side (BR-007): the link is
   * deactivated and un-preferred, never removed (`Suppliers.Application/Features/UnlinkSupplierProduct.cs`),
   * so it drops out of both catalogue reads, which filter on `IsActive`. `204 No Content`. */
  unlink(id: string) {
    return this.http.delete<void>(`/api/supplier-products/${id}`);
  }

  /** `Inventory.SupplierProducts.SetPreferred`. Sets this link preferred; the server clears any
   * other preferred link for the same product. */
  setPreferred(id: string) {
    return this.http.put<void>(`/api/supplier-products/${id}/preferred`, {});
  }
}
