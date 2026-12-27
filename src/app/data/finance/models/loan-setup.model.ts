// R2W1 — copied from association_api `Finance.Contracts/Loans/LoanSetupContracts.cs` (finance-r2 @ e761607) and the
// request records of `LoanSetupEndpoints.cs:176-188`.
import type { LoanListItem } from './loan.model';

export interface LoanCenterItem {
  readonly id: string;
  readonly nameAr: string;
  readonly isActive: boolean;
}

export interface LoanVillageItem {
  readonly id: string;
  readonly centerId: string;
  readonly centerNameAr: string;
  readonly nameAr: string;
  readonly isActive: boolean;
}

export interface LoanProjectItem {
  readonly id: string;
  readonly nameAr: string;
  readonly isActive: boolean;
}

/** A funding type; `discountRate` is a fraction. Locked once a loan uses it (`Loan.ProductLocked`). */
export interface LoanProductItem {
  readonly id: string;
  readonly nameAr: string;
  readonly amount: number;
  readonly discountRate: number;
  readonly discountAmount: number;
  readonly months: number;
  readonly netDue: number;
  readonly installment: number;
  readonly lastInstallment: number;
  readonly notes: string | null;
  readonly isLocked: boolean;
  readonly isActive: boolean;
  readonly borrowerCount: number;
  readonly collected: number;
  readonly remaining: number;
}

/** `POST/PUT /loans/products` (`ProductRequest`). */
export interface ProductRequest {
  readonly nameAr: string;
  readonly amount: number;
  readonly discountRate: number;
  readonly months: number;
  readonly notes: string | null;
}

export interface LoanSettings {
  readonly daysToExecution: number;
  readonly lateGraceDays: number;
}

export interface BorrowerItem {
  readonly id: string;
  readonly fullName: string;
  readonly nationalId: string;
  readonly phone: string | null;
  readonly centerId: string;
  readonly centerNameAr: string;
  readonly villageId: string;
  readonly villageNameAr: string;
  readonly familyId: string | null;
  readonly notes: string | null;
  readonly isActive: boolean;
  readonly loanCount: number;
  readonly openLoanCount: number;
}

/** `POST/PUT /borrowers` (`BorrowerRequest`). */
export interface BorrowerRequest {
  readonly fullName: string;
  readonly nationalId: string;
  readonly phone: string | null;
  readonly centerId: string;
  readonly villageId: string;
  readonly familyId: string | null;
  readonly notes: string | null;
}

/** `GET /borrowers/{id}`: `status` = the latest loan's display status or `NoFunding`. */
export interface BorrowerDetail {
  readonly borrower: BorrowerItem;
  readonly status: string;
  readonly loans: readonly LoanListItem[];
}

/** `GET /loans/lookups/accounts` — the loan-fund accounts the caller may use (the officer's picker; never `/accounts`). */
export interface LoanAccountLookupItem {
  readonly id: string;
  readonly number: string;
  readonly nameAr: string;
  readonly type: string;
  /** The fund's main box; it comes first. */
  readonly isMain?: boolean;
}

export interface LoanProductLookupItem {
  readonly id: string;
  readonly nameAr: string;
  readonly amount: number;
  readonly discountRate: number;
  readonly months: number;
  readonly netDue: number;
  readonly installment: number;
  readonly lastInstallment: number;
}
