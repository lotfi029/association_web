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
 * - `MealSummary` — `Kitchen.Contracts/Meals/MealContracts.cs:5`
 * - `SupplierSummary` — `Suppliers.Contracts/Suppliers/SupplierContracts.cs:5`
 * - `BeneficiarySummary` — `Beneficiaries.Contracts/Beneficiaries/BeneficiaryContracts.cs:5`
 *
 * None of these routes are called anywhere else in M0 — no module screens exist yet — this file
 * and `master-data-api.service.ts` exist solely so `reference-store.ts`'s per-permission cache
 * selection has a real, verbatim-sourced "other branch" to pick between, per the M0 brief's own
 * instruction that the mechanism is built now and exercised starting M1.
 */

/** INV3 (API `Inventory.Contracts/Items/ItemContracts.cs` `ItemSummary`): an item — plain, template or variant. A
 * template is never stocked (D4); `kind=Stock` lists the others. One stock unit per item (C6). */
export interface ItemSummary {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly itemGroupId: string;
  readonly stockUomId: string;
  readonly kind: 'Plain' | 'Template' | 'Variant';
  readonly variantOfId: string | null;
  readonly isLendable: boolean;
  readonly defaultLoanDays: number | null;
  readonly description: string | null;
  readonly isActive: boolean;
  /** How many variants a template has, stopped ones too (association_docs#235). */
  readonly variantCount?: number;
}

/** INV3 (API `ItemGroupSummary`): an item group «قسم», a tree of ≤ 5 levels. The web maps it onto `CategorySummary`
 * (`parentId` → `parentCategoryId`) so the CAT tree code keeps working (WC5). */
export interface ItemGroupSummary {
  readonly id: string;
  readonly nameAr: string;
  readonly parentId: string | null;
  readonly isActive: boolean;
  readonly level: number;
  readonly pathAr: string;
  /** J (D-6): server-generated «GRP-0001», read-only. */
  readonly code?: string;
  /** J (D-7): unique among the parent's children. */
  readonly sortOrder?: number;
}

/** @deprecated INV3: the INV2 product shape (its route is gone in V3). Kept only for the INV2 product screens
 * until W3 replaces them. */
export interface ProductSummary {
  readonly id: string;
  readonly sku: string;
  readonly nameAr: string;
  readonly categoryId: string;
  /** UOM: the optional default unit. */
  readonly unitOfMeasureId: string | null;
  readonly isBatchTracked: boolean;
  readonly shelfLifeDays: number | null;
  readonly description: string | null;
  readonly isActive: boolean;
  /** LR (D7): lent as numbered units, never distributed. Optional - older payloads and fixtures omit it. */
  readonly isLendable?: boolean;
  readonly defaultLoanDays?: number | null;
}

export interface CategorySummary {
  readonly id: string;
  readonly nameAr: string;
  readonly parentCategoryId: string | null;
  readonly isActive: boolean;
  /** CAT: 1 for a top-level category (the tree is at most 5 levels deep). */
  readonly level: number;
  /** CAT: «أغذية / حبوب / أرز». */
  readonly pathAr: string;
  /** J: server-generated «GRP-0001». */
  readonly code?: string;
  /** J: the display order among the parent's children. */
  readonly sortOrder?: number;
}

export interface UnitOfMeasureSummary {
  readonly id: string;
  readonly nameAr: string;
  readonly symbol: string | null;
  readonly allowsFractions: boolean;
  readonly isActive: boolean;
  /** J (D-6): server-generated «UOM-0001», read-only. */
  readonly code?: string;
  /** J (D-7): unique display order. */
  readonly sortOrder?: number;
}

export interface WarehouseSummary {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly warehouseType: string;
  readonly address: string | null;
  readonly notes: string | null;
  readonly isActive: boolean;
  /** The one system kitchen store. */
  readonly isKitchenStore?: boolean;
  /** D12: every warehouse has a category; «خارج المخزون الرئيسي» is the category's flag. */
  readonly categoryId: string;
  readonly categoryNameAr: string | null;
  readonly outsideMainStock: boolean;
  /** INV2-S8 (D2): a transfer into it waits in transit until received. */
  readonly requireReceiving?: boolean;
}

/** D12: a warehouse category. */
export interface WarehouseCategorySummary {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly outsideMainStock: boolean;
  readonly notes: string | null;
  readonly sortOrder: number;
  readonly isActive: boolean;
  readonly isGeneral: boolean;
  readonly warehouseCount: number;
}

/** KW0: the fields of `GET /api/kitchen/meals` (`Kitchen.Contracts` `MealSummary`) a name / picker needs. */
export interface MealSummary {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly categoryNameAr: string | null;
  readonly unitLabel: string;
  readonly shelfLifeHours: number;
  readonly currentVersionId: string | null;
  readonly isActive: boolean;
}

export interface SupplierSummary {
  readonly id: string;
  readonly nameAr: string;
  readonly supplierType: string;
  /** PNK: the type row (`sup.SupplierTypes`) and its Arabic name; a custom type has no fixed code word. */
  readonly supplierTypeId?: string | null;
  readonly supplierTypeNameAr?: string | null;
  /** PNK: the seeded «الجمعية» row - read-only. */
  readonly isSystem?: boolean;
  readonly phone: string | null;
  readonly email: string | null;
  readonly address: string | null;
  readonly contactPerson: string | null;
  readonly taxNumber: string | null;
  readonly notes: string | null;
  readonly isActive: boolean;
  /** RVF: active catalogue links, counted by the list read itself (null without SupplierProducts.View). */
  readonly catalogueCount?: number | null;
}

/** BS-A2: one of a beneficiary's case types (`CaseTypeRef`), its name included. */
export interface CaseTypeRef {
  readonly id: string;
  readonly nameAr: string;
}

/** BS-A2: a beneficiary's priority (`PriorityRef`); `colorToken` names a design-token tone (danger, warning, …). */
export interface PriorityRef {
  readonly id: string;
  readonly nameAr: string;
  readonly rank: number;
  readonly colorToken: string;
}

/** FAM-W1: the family's active head (`FamilyHeadRef`). */
export interface FamilyHeadRef {
  readonly beneficiaryId: string;
  readonly beneficiaryNumber: string;
  readonly fullNameAr: string;
  readonly nationalId: string | null;
  /** FC A1 (S1): the social status is personal now - the head's. */
  readonly socialStatusId: string | null;
  readonly socialStatusAr: string | null;
}

/** FC A1 (ERD rule 12): the family's state. */
export type FamilyStatus = 'Active' | 'Waiting' | 'Suspended' | 'Inactive';

/** FAM-W1: `IncomeStatusRef`. */
export interface IncomeStatusRef {
  readonly id: string;
  readonly nameAr: string;
}

/** FAM-W1: the family this one was merged into (`MergedIntoRef`, «مدمجة في BEN_x»). */
export interface MergedIntoRef {
  readonly id: string;
  readonly number: string;
}

/** FAM-W1: the member a list search matched (`MatchedBeneficiaryRef`). */
export interface MatchedBeneficiaryRef {
  readonly id: string;
  readonly number: string;
  readonly fullNameAr: string;
}

/**
 * The family («أسرة» — the beneficiary row, same id and `BEN_` number). FAM-W1 (API FAM-A2, coupled release):
 * `nationalId`/`dateOfBirth` are gone (they are the members'; `head` carries the head's national id) and
 * `householdSize` is `declaredHouseholdSize` (registered = `membersCount`, active members).
 */
/** FC A1: `FamilySummary` of `GET /api/families` (the family; a person is a `FamilyMemberDto`). `isActive` = not
 * Inactive (Waiting and Suspended are still active for aid). */
export interface BeneficiarySummary {
  readonly id: string;
  readonly familyNumber: string;
  readonly nameAr: string;
  readonly phone: string | null;
  readonly declaredHouseholdSize: number | null;
  readonly address: string | null;
  readonly notes: string | null;
  readonly isActive: boolean;
  readonly status: FamilyStatus;
  readonly statusAr: string;
  readonly statusSince: string | null;
  readonly statusReason: string | null;
  readonly registeredOn: string;
  readonly waitingBeneficiariesCount: number;
  readonly incompleteIdentityCount: number;
  /** BS-A2: 1..10 case types (was one `caseTypeId`), names included. */
  readonly caseTypes: readonly CaseTypeRef[];
  /** BS-A2: `null` for a beneficiary with no priority (every pre-BS row — never guessed). */
  readonly priority: PriorityRef | null;
  readonly head: FamilyHeadRef | null;
  readonly membersCount: number;
  readonly incomeStatus: IncomeStatusRef | null;
  readonly monthlyIncome: number | null;
  readonly incomeSources: string | null;
  readonly mergedInto: MergedIntoRef | null;
  readonly hasOrphans: boolean;
  /** Health data: present only for a holder of `Inventory.Beneficiaries.Members.Health` (the API omits a null). Gate
   * on the permission, never on the key. */
  readonly hasDisabledMember?: boolean | null;
  /** Only on a list search that matched a member rather than the family itself. */
  readonly matchedBeneficiary?: MatchedBeneficiaryRef | null;
  /** FC A2: the standard address (ids, names, the detail line). */
  readonly standardAddress: FamilyAddressRef;
  readonly benefitsFromFoodBank: boolean | null;
  readonly hasRationCard: boolean | null;
  /** FC A2 (F8): the stored totals, recomputed by the server on every change to their source rows. */
  readonly totals: FamilyTotals;
  readonly researcherOpinion: string | null;
  readonly researcherOpinionAr: string | null;
  /** RD2-R1 (S2): the family's ACTIVE sponsorships, org-wide - a count only (no amounts, no numbers). */
  readonly activeSponsorships?: number;
  /** LR (plan §7.2): open lent units of the household, and how many of them are overdue. */
  readonly openLendingUnits?: number;
  readonly overdueLendingUnits?: number;
  /** «ما تنتظره الآن» and «آخر مساعدة»: the family read always, the list with `withNow=true` (a null is left out). */
  readonly nextNeed?: FamilyNextNeed | null;
  readonly lastAidOn?: string | null;
}

/** The open need to look at first: the caller's turn, then the urgent, then the oldest (never a hidden medical one). */
export interface FamilyNextNeed {
  readonly id: string;
  readonly number: string;
  readonly titleAr: string;
  readonly kind: 'Issue' | 'Lending' | 'Finance' | string;
  readonly turn: 'Now' | 'Step' | 'Other' | string;
  readonly waitsFor: 'Stock' | 'Finance' | 'Data' | null;
  /** Why it waits, as the need's own read says it (`NeedDto`). Absent from an API older than association_docs#316. */
  readonly tags?: readonly ('Incomplete' | 'Available' | 'Unavailable' | 'Buying' | 'AwaitingCompletion')[] | null;
  readonly missing?: readonly string[] | null;
}

/** FC A2: a family's standard address. */
export interface FamilyAddressRef {
  readonly governorateId: string | null;
  readonly governorateAr: string | null;
  readonly centerId: string | null;
  readonly centerAr: string | null;
  readonly villageId: string | null;
  readonly villageAr: string | null;
  readonly detail: string | null;
}

/** FC A2 (F8): the family's stored totals. `incomePerCapita` = net ÷ active people (null with none). */
export interface FamilyTotals {
  readonly membersCount: number;
  readonly totalIncome: number;
  readonly totalExpenses: number;
  readonly netIncome: number;
  readonly incomePerCapita: number | null;
  readonly totalNeedsCount: number;
  /** NWF (Q3): Draft needs. */
  readonly openNeedsCount: number;
  /** NWF (Q3): the Draft finance needs' amounts; null without Finance.Transactions.View (show «—», never 0). */
  readonly openFinanceAmount: number | null;
}
