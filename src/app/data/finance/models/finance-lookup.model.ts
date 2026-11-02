/**
 * W8 (Finance 1). `/api/finance/lookups/*` — read verbatim from `Finance.Contracts/Lookups/FinanceLookupContracts.cs` and
 * `Finance.Contracts/Lookups/EmployeeLookupContracts.cs`; routes in
 * `Finance.Infrastructure/Endpoints/FinanceLookupAndSettingEndpoints.cs`.
 *
 * Gates: accounts / categories / beneficiaries / kitchens / seasons need `Finance.Transactions.View` or
 * `Finance.Sponsorships.View`; employees needs `Finance.Funds.AssignAccess` or `Finance.Accounts.Manage`.
 * `ids` (repeated `?ids=a&ids=b`, ≤ 200) resolves inactive rows too; `search` returns active rows only. The accounts and
 * categories lookups take no `ids` (they return every active, in-scope row).
 */
export interface AccountLookupItem {
  readonly id: string;
  readonly number: string;
  readonly nameAr: string;
  readonly type: string;
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly fundKind: string;
  readonly balance: number;
}

export interface CategoryLookupItem {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly direction: string;
  readonly appliesTo: string;
  readonly parentId: string | null;
}

export interface FinanceBeneficiaryLookupItem {
  readonly id: string;
  readonly number: string;
  readonly fullNameAr: string;
  readonly isActive: boolean;
  /** FC A1: the family is «موقوفة» - still allowed; the picker warns. */
  readonly isSuspended?: boolean;
}

/** FAM-A6 `FinanceFamilyMemberLookupItem` (`GET /lookups/beneficiaries/{familyId}/members`, `Finance.Sponsorships.Manage`):
 * the family's ACTIVE members, orphans first, then by number. No national id, gender, age or health. */
export interface FinanceFamilyMemberLookupItem {
  readonly id: string;
  readonly number: string;
  readonly fullNameAr: string;
  readonly relationAr: string;
  readonly isOrphan: boolean;
}

export interface FinanceKitchenLookupItem {
  readonly id: string;
  readonly nameAr: string;
  readonly isActive: boolean;
}

/** Every season status (a historic season is a valid dimension). */
export interface FinanceSeasonLookupItem {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly kitchenId: string;
  readonly status: string;
}

/** WA (G-A1): the fund access list's and the account custodian's employee picker. `take` is clamped to [1, 50]. */
export interface FinanceEmployeeLookupItem {
  readonly id: string;
  readonly employeeNumber: string;
  readonly fullNameAr: string;
  readonly isActive: boolean;
}

/** The id/search/take query every ids-capable lookup accepts. */
export interface FinanceLookupQuery {
  readonly search?: string | null;
  readonly ids?: readonly string[];
  readonly take?: number;
}
