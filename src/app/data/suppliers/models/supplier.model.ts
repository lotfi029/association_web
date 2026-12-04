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

/** PNK: a row of `GET /api/suppliers/types` (`SupplierTypeItem`). `code` is a seeded code (Vendor, …) or `ST-0006`… */
export interface SupplierTypeItem {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly sortOrder: number;
  readonly isActive: boolean;
  readonly supplierCount: number;
  /** The features (`SupplierTypeFeature`) this type is allowed for. */
  readonly allowedFor: readonly string[];
}

/** PNK: the four places a type rule applies to. */
export type SupplierTypeFeature = 'PurchaseOrderSupplier' | 'LineSponsor' | 'MealRecipient' | 'Sponsorship';

/** PNK: a row of `GET /api/suppliers/type-rules` - at least one type (an empty rule is refused). */
export interface SupplierTypeRuleItem {
  readonly feature: SupplierTypeFeature;
  readonly nameAr: string;
  readonly supplierTypeIds: readonly string[];
}

export interface CreateSupplierCommand {
  readonly nameAr: string;
  /** A type code: a seeded one (`SupplierType`) or a custom row's code. The API resolves it to the type row. */
  readonly supplierType: SupplierType | string;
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
