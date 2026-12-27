import type { TransactionSource, TransactionStatus, TransactionType } from './transaction.model';

/**
 * W8 (Finance 1). `/api/finance/funds` — read verbatim from
 * `Finance.Contracts/Funds/FundContracts.cs` and `Finance.Infrastructure/Endpoints/FundAccountCategoryEndpoints.cs`.
 * `kind` travels as its name; money is a number with at most 2 decimals. The list is not paged (a handful of funds) and is
 * fund-scoped: a fund outside the caller's `FundAccess` (without `Finance.Funds.AllFunds`) is 404, never 403.
 */
export type FundKind = 'General' | 'Kitchen' | 'Loan' | 'Other';

/** `FundSummary` — the balance is the sum of the fund's own movements, split into cash and bank: one part may be below
 * zero while the balance is not. */
export interface FundSummary {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly kind: FundKind;
  readonly isSystem: boolean;
  readonly isActive: boolean;
  readonly notes: string | null;
  readonly balance: number;
  readonly cashBalance: number;
  readonly bankBalance: number;
  readonly accountCount: number;
  /** What the documents that wait to post would bring in and take out, and how many they are (also those that
   * move nothing). Absent on an older API. */
  readonly waitingIn?: number;
  readonly waitingOut?: number;
  readonly waitingCount?: number;
  /** «يسمح بالسالب»: a posting may take it below zero once somebody confirms it (association_docs#157). */
  readonly allowNegative: boolean;
  /** The module the fund serves; one active fund at most serves each. */
  readonly servesModule: FundModule | null;
  /** This is a sponsorship program's pocket, inside that fund (association_docs#158). */
  readonly parentFundId?: string | null;
  /** The pockets inside this fund: how many are open, and the sums of all of them. The fund's own figures leave them out. */
  readonly pockets?: FundPocketsSum | null;
}

export interface FundPocketsSum {
  readonly count: number;
  readonly balance: number;
  readonly cashBalance: number;
  readonly bankBalance: number;
  readonly waitingIn: number;
  readonly waitingOut: number;
  readonly waitingCount: number;
}

export type FundModule = 'Inventory' | 'Kitchen' | 'Needs' | 'Sponsorships' | 'Loans';

/** One change of a fund (`GET /funds/{id}/changes`, `Finance.Funds.View`), newest first. `from` / `to` as text: `true` / `false`, a
 * module's name, the fund's own name, or null. */
export interface FundChange {
  readonly atUtc: string;
  readonly field: 'Created' | 'NameAr' | 'IsActive' | 'AllowNegative' | 'ServesModule';
  readonly from: string | null;
  readonly to: string | null;
  readonly byEmployeeId: string | null;
  readonly byNameAr: string | null;
}

/** One document of the fund (`GET /funds/{id}/documents`, `Finance.Transactions.View`; `page` 0-based, `X-Total-Count`,
 * newest first). `effect` is what it did to this fund, null while it is not posted. */
export interface FundDocument {
  readonly id: string;
  readonly number: string;
  readonly type: TransactionType;
  readonly status: TransactionStatus;
  readonly date: string;
  readonly amount: number;
  readonly effect: number | null;
  readonly accountNameAr: string | null;
  readonly toAccountNameAr: string | null;
  readonly categoryNameAr: string | null;
  readonly counterpartyAr: string | null;
  readonly notes: string | null;
  /** Null for a supplier's receipt or return: only the inventory knows whose it is. */
  readonly source: TransactionSource | null;
  readonly needsReview: boolean;
  /** The other fund of a transfer between two funds; null too when the caller may not see it. */
  readonly otherFundNameAr: string | null;
  /** The program's pocket it is on, when it is not on the fund asked for. */
  readonly pocketNameAr?: string | null;
}

/** The filters of a fund's documents; `from` / `to` bound the document's date, inclusive. */
export interface FundDocumentFilters {
  readonly from: string;
  readonly to: string;
  readonly search: string;
  /** 1-based, as the pager counts. */
  readonly page: number;
  readonly size: number;
}

/** `FundAccessItem` — one employee on the fund's access list (`GET /funds/{id}/access`, `Finance.Funds.AssignAccess`). */
export interface FundAccessItem {
  readonly employeeId: string;
  readonly employeeNumber: string;
  readonly fullNameAr: string;
  readonly isActive: boolean;
  readonly grantedBy: string;
  readonly grantedAtUtc: string;
}

/** `CreateFundCommand` (the body of `POST /funds`). Arabic name only (BS-A1b: no English name). */
export interface CreateFundCommand {
  readonly code: string;
  readonly nameAr: string;
  readonly notes: string | null;
  readonly servesModule?: FundModule | null;
  /** Only by a `Finance.Funds.AllowNegative` holder (else 403). */
  readonly allowNegative?: boolean;
}

/** The endpoint's `FundRequest` (`PUT /funds/{id}`) — Arabic name only (BS-A1b). */
export interface UpdateFundRequest {
  readonly nameAr: string;
  readonly notes: string | null;
}
