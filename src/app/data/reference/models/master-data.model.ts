/**
 * M0. Wire shapes for the master-data "whole list" endpoints that already exist on `master`
 * (pre-`web-support-b1`, so live-verifiable today) and that `reference-store.ts` uses as the
 * "holder of the real View permission" branch of each cache's per-permission source — e.g. a user
 * with `Inventory.Products.View` reads the full product list from here rather than from the
 * Kitchen-scoped B1 lookup. Read verbatim from each module's own `*Contracts.cs` record, camelCase
 * on the wire (same confirmed convention as `reference.model.ts`):
 * - `ProductSummary` — `Inventory.Contracts/Products/ProductContracts.cs:5`
 * - `CategorySummary` — `Inventory.Contracts/Categories/CategoryContracts.cs:5`
 * - `UnitOfMeasureSummary` — `Inventory.Contracts/Units/UnitOfMeasureContracts.cs:5`
 * - `WarehouseSummary` — `Inventory.Contracts/Warehouses/WarehouseContracts.cs:5`
 * - `KitchenSummary` — `Kitchen.Contracts/Kitchens/KitchenContracts.cs:5`
 * - `MealSummary` — `Kitchen.Contracts/Meals/MealContracts.cs:5`
 * - `SupplierSummary` — `Suppliers.Contracts/Suppliers/SupplierContracts.cs:5`
 * - `BeneficiarySummary` — `Beneficiaries.Contracts/Beneficiaries/BeneficiaryContracts.cs:5`
 *
 * None of these routes are called anywhere else in M0 — no module screens exist yet — this file
 * and `master-data-api.service.ts` exist solely so `reference-store.ts`'s per-permission cache
 * selection has a real, verbatim-sourced "other branch" to pick between, per the M0 brief's own
 * instruction that the mechanism is built now and exercised starting M1.
 */

export interface ProductSummary {
  readonly id: string;
  readonly sku: string;
  readonly nameAr: string;
  readonly nameEn: string | null;
  readonly categoryId: string;
  readonly unitOfMeasureId: string;
  readonly isBatchTracked: boolean;
  readonly shelfLifeDays: number | null;
  readonly description: string | null;
  readonly isActive: boolean;
}

export interface CategorySummary {
  readonly id: string;
  readonly nameAr: string;
  readonly nameEn: string | null;
  readonly parentCategoryId: string | null;
  readonly isActive: boolean;
}

export interface UnitOfMeasureSummary {
  readonly id: string;
  readonly nameAr: string;
  readonly nameEn: string | null;
  readonly symbol: string | null;
  readonly allowsFractions: boolean;
  readonly isActive: boolean;
}

export interface WarehouseSummary {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly nameEn: string | null;
  readonly warehouseType: string;
  readonly address: string | null;
  readonly notes: string | null;
  readonly isActive: boolean;
  /** KS-A1 (S2): a kitchen store (مخزن المطبخ) is a warehouse linked to a kitchen. */
  readonly kitchenId?: string | null;
  readonly kitchenNameAr?: string | null;
  readonly isKitchenStore?: boolean;
}

export interface KitchenSummary {
  readonly id: string;
  readonly nameAr: string;
  readonly nameEn: string | null;
  readonly location: string | null;
  readonly isActive: boolean;
}

export interface MealSummary {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly nameEn: string | null;
  readonly yieldServings: number;
  readonly shelfLifeHours: number;
  readonly isActive: boolean;
}

export interface SupplierSummary {
  readonly id: string;
  readonly nameAr: string;
  readonly nameEn: string | null;
  readonly supplierType: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly address: string | null;
  readonly contactPerson: string | null;
  readonly taxNumber: string | null;
  readonly notes: string | null;
  readonly isActive: boolean;
}

export interface BeneficiarySummary {
  readonly id: string;
  readonly beneficiaryNumber: string;
  readonly fullNameAr: string;
  readonly fullNameEn: string | null;
  readonly nationalId: string | null;
  readonly dateOfBirth: string | null;
  readonly phone: string | null;
  readonly socialStatusId: string;
  readonly caseTypeId: string;
  readonly householdSize: number | null;
  readonly address: string | null;
  readonly notes: string | null;
  readonly isActive: boolean;
  readonly registeredOn: string;
}
