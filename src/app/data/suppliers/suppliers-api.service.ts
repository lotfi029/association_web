import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CreateSupplierCommand,
  SupplierProductItem,
  SupplierSummary,
  SupplierTypeItem,
  SupplierTypeRuleItem,
  UpdateSupplierRequest,
} from './models/supplier.model';

/**
 * M2. `/api/suppliers` — read verbatim from `Suppliers.Contracts/Suppliers/SupplierContracts.cs`
 * and `Suppliers.Infrastructure/Endpoints/SupplierEndpoints.cs`. No separate "active suppliers"
 * lookup route exists — `list(false)` (the default) is the "active only" read.
 */
@Injectable({ providedIn: 'root' })
export class SuppliersApiService {
  private readonly http = inject(HttpClient);

  /** `Inventory.Suppliers.View`. */
  list(includeInactive = false, supplierType?: string) {
    const params: Record<string, string | boolean> = { includeInactive };
    if (supplierType) params['supplierType'] = supplierType;
    return this.http.get<readonly SupplierSummary[]>('/api/suppliers', { params });
  }

  /** `Inventory.Suppliers.Create`. */
  create(command: CreateSupplierCommand) {
    return this.http.post<{ id: string }>('/api/suppliers', command);
  }

  /** `Inventory.Suppliers.Update`. */
  update(id: string, request: UpdateSupplierRequest) {
    return this.http.put<void>(`/api/suppliers/${id}`, request);
  }

  /** `Inventory.Suppliers.ChangeStatus`. */
  setActive(id: string, isActive: boolean) {
    return this.http.put<void>(`/api/suppliers/${id}/active`, { isActive });
  }

  /** `Inventory.SupplierProducts.View`. Products this supplier carries. */
  products(id: string) {
    return this.http.get<readonly SupplierProductItem[]>(`/api/suppliers/${id}/products`);
  }

  /** PNK: the type table (lookup readers). */
  types(includeInactive = false) {
    return this.http.get<readonly SupplierTypeItem[]>('/api/suppliers/types', { params: { includeInactive } });
  }

  /** PNK, `Inventory.Suppliers.Update`. */
  createType(input: { nameAr: string; sortOrder?: number | null }) {
    return this.http.post<{ id: string }>('/api/suppliers/types', input);
  }

  updateType(id: string, input: { nameAr: string; sortOrder: number }) {
    return this.http.put<void>(`/api/suppliers/types/${id}`, input);
  }

  setTypeActive(id: string, isActive: boolean) {
    return this.http.put<void>(`/api/suppliers/types/${id}/active`, { isActive });
  }

  reorderTypes(items: readonly { id: string; sortOrder: number }[]) {
    return this.http.put<void>('/api/suppliers/types/reorder', { items });
  }

  /** PNK: which types each feature accepts (lookup readers). */
  typeRules() {
    return this.http.get<readonly SupplierTypeRuleItem[]>('/api/suppliers/type-rules');
  }

  /** PNK, `Inventory.Suppliers.Update`. `feature` is a fixed enum name, never free text. */
  setTypeRule(feature: string, supplierTypeIds: readonly string[]) {
    return this.http.put<void>(`/api/suppliers/type-rules/${feature}`, { supplierTypeIds });
  }
}
