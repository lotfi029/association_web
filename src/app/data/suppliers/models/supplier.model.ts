/**
 * M2. Wire shapes for `/api/suppliers` and `/api/supplier-products`, read verbatim from
 * `Suppliers.Contracts/Suppliers/{SupplierContracts,SupplierProductContracts}.cs` and
 * `Suppliers.Infrastructure/Endpoints/SupplierEndpoints.cs`. `SupplierSummary` is the exact same
 * shape `data/reference`'s `MasterDataApiService` already reads for `ReferenceStore` — reused from
 * there, per the `data -> data/reference` boundary carve-out (same pattern as M1's
 * `data/inventory/models/inventory.model.ts`).
 */
export type { SupplierSummary } from '@data/reference/models/master-data.model';

/** `Suppliers.Domain/Enums/SupplierType.cs` — travels as its enum name string, never a numeric
 * code (same convention as Inventory's `WarehouseType`). */
export type SupplierType = 'Vendor' | 'DonorIndividual' | 'DonorOrganisation' | 'Government' | 'Other';

export interface CreateSupplierCommand {
  readonly nameAr: string;
  readonly nameEn?: string | null;
  readonly supplierType: SupplierType;
  readonly phone?: string | null;
  readonly email?: string | null;
  readonly address?: string | null;
  readonly contactPerson?: string | null;
  readonly taxNumber?: string | null;
  readonly notes?: string | null;
}

export type UpdateSupplierRequest = CreateSupplierCommand;

/** `SupplierProductItem` — one link row, either "products this supplier carries"
 * (`GET /api/suppliers/{id}/products`) or "suppliers carrying this product"
 * (`GET /api/supplier-products/by-product/{productId}`) depending on which list fetched it. */
export interface SupplierProductItem {
  readonly id: string;
  readonly supplierId: string;
  readonly productId: string;
  readonly supplierSku: string | null;
  readonly lastKnownUnitValue: number | null;
  readonly isPreferred: boolean;
  readonly notes: string | null;
  readonly isActive: boolean;
}

export interface LinkSupplierProductCommand {
  readonly supplierId: string;
  readonly productId: string;
  readonly supplierSku?: string | null;
  readonly lastKnownUnitValue?: number | null;
  readonly notes?: string | null;
}
