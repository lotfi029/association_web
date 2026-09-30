/**
 * W10 (Finance 3). Sponsorships «الكفالات» — read verbatim from
 * `Finance.Contracts/Sponsorships/SponsorshipContracts.cs`; routes in `Finance.Infrastructure/Endpoints/SponsorshipEndpoints.cs`.
 * Enums travel as their names; money is a number with ≤ 2 decimals; dates are `yyyy-MM-dd`.
 *
 * Gates: reads `Finance.Sponsorships.View`; create/edit/workflow and the sponsor settings (read too) `…Manage`; a payment
 * `…RecordPayment`. Fund scope is 404 (`Sponsorship.NotFound`), including a sponsor's settings when any of the sponsor's
 * sponsorships is outside the caller's funds (FIN-FIX-1 C2).
 */

export type SponsorshipStatus = 'Draft' | 'Active' | 'Suspended' | 'Completed' | 'Cancelled';
export type SponsorshipPreset = 'Weekly' | 'Monthly' | 'Quarterly' | 'SemiAnnual' | 'Yearly' | 'Custom';
export type IntervalUnit = 'Day' | 'Week' | 'Month' | 'Year';
export type OverpaymentPolicy = 'Reject' | 'Credit';

/** FR-34 — the same numbers everywhere. `credit` is «رصيد دائن»; `collectionRate` = received ÷ dueToDate, a percentage. */
export interface SponsorshipTotals {
  readonly expected: number;
  readonly dueToDate: number;
  readonly received: number;
  readonly pending: number;
  readonly remaining: number;
  readonly overdue: number;
  readonly overdueCount: number;
  readonly credit: number;
  readonly collectionRate: number;
}

/** `state` Open/Suspended/Cancelled/Waived (stored); `paymentStatus` Paid/PartiallyPaid/Unpaid or the stored state (derived). */
export interface InstallmentItem {
  readonly id: string;
  readonly seqNo: number;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly dueDate: string;
  readonly expectedAmount: number;
  readonly paidAmount: number;
  readonly state: string;
  readonly paymentStatus: string;
  readonly isOverdue: boolean;
}

/** A payment (an income carrying this sponsorship) and how its money was allocated. `status` is the transaction's. */
export interface SponsorshipPaymentItem {
  readonly transactionId: string;
  readonly number: string;
  readonly date: string;
  readonly amount: number;
  readonly status: string;
  readonly reversedByTransactionId: string | null;
  readonly allocatedToInstallments: number;
  readonly credit: number;
}

export interface SponsorshipSummary {
  readonly id: string;
  readonly number: string;
  readonly sponsorSupplierId: string;
  readonly sponsorNameAr: string;
  readonly beneficiaryId: string;
  readonly beneficiaryNameAr: string;
  readonly fundId: string;
  readonly amount: number;
  readonly preset: SponsorshipPreset;
  readonly intervalUnit: IntervalUnit;
  readonly intervalCount: number;
  readonly startDate: string;
  readonly endDate: string;
  readonly status: SponsorshipStatus;
  readonly totals: SponsorshipTotals;
}

export interface SponsorshipDetail {
  readonly id: string;
  readonly number: string;
  readonly sponsorSupplierId: string;
  readonly sponsorNameAr: string;
  readonly beneficiaryId: string;
  readonly beneficiaryNameAr: string;
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly categoryId: string;
  readonly categoryNameAr: string;
  readonly amount: number;
  readonly preset: SponsorshipPreset;
  readonly intervalUnit: IntervalUnit;
  readonly intervalCount: number;
  readonly startDate: string;
  readonly endDate: string;
  readonly status: SponsorshipStatus;
  readonly purpose: string | null;
  readonly notes: string | null;
  readonly suspendedFrom: string | null;
  readonly cancelReason: string | null;
  readonly completeReason: string | null;
  readonly graceDays: number;
  readonly overpaymentPolicy: OverpaymentPolicy;
  readonly totals: SponsorshipTotals;
  readonly installments: readonly InstallmentItem[];
  readonly payments: readonly SponsorshipPaymentItem[];
}

/**
 * FU-1 (API CSV-1 A-2). The list's totals over the whole filter, not the page — read verbatim from
 * `Finance.Contracts/Sponsorships/SponsorshipContracts.cs` (`SponsorshipListTotals`), computed in
 * `Finance.Application/Features/Sponsorships/GetSponsorships.cs` from each row's `SponsorshipTotalsCalculator` figures.
 * `overdueCount` counts sponsorships with at least one overdue installment (not the installments).
 */
export interface SponsorshipListTotals {
  readonly count: number;
  readonly active: number;
  readonly received: number;
  readonly remaining: number;
  readonly overdue: number;
  readonly overdueCount: number;
}

export interface SponsorshipPage {
  readonly items: readonly SponsorshipSummary[];
  readonly totalCount: number;
  readonly page: number;
  readonly pageSize: number;
  /** CSV-1: absent from an API before it — the tiles then sum the page shown. */
  readonly totals?: SponsorshipListTotals;
}

export interface SponsorshipListQuery {
  readonly status?: string | null;
  readonly sponsorId?: string | null;
  readonly beneficiaryId?: string | null;
  readonly overdueOnly?: boolean;
  readonly page?: number;
  readonly size?: number;
}

/** `POST /sponsorships` and `PUT /sponsorships/{id}` (Draft only) share this body. `intervalUnit`/`intervalCount` are read
 * for Custom only; `fundId` defaults to the General fund, `categoryId` to «كفالات». */
export interface SponsorshipRequest {
  readonly sponsorSupplierId: string;
  readonly beneficiaryId: string;
  readonly fundId: string | null;
  readonly categoryId: string | null;
  readonly amount: number;
  readonly preset: SponsorshipPreset;
  readonly intervalUnit: IntervalUnit | null;
  readonly intervalCount: number | null;
  readonly startDate: string;
  readonly endDate: string;
  readonly purpose: string | null;
  readonly notes: string | null;
}

/** A new amount from `effectiveDate` (unpaid, unstarted installments only) and optionally a new end date. */
export interface AmendSponsorshipRequest {
  readonly amount: number;
  readonly effectiveDate: string;
  readonly endDate: string | null;
}

/** `waiveRemaining` must be true when installments are unpaid or credit remains (409 `HasUnpaid` / `HasCredit`). */
export interface CompleteSponsorshipRequest {
  readonly reason: string;
  readonly waiveRemaining: boolean;
}

/** A payment: an Income (PendingApproval) in the sponsorship's fund and category; allocated FIFO when approved. */
export interface RecordSponsorshipPaymentRequest {
  readonly amount: number;
  readonly date: string;
  readonly accountId: string;
  readonly paymentMethod: string | null;
  readonly reference: string | null;
  readonly notes: string | null;
}

/** O4: the sponsor's effective settings; `isDefault` when the sponsor has no row of its own (the global defaults apply). */
export interface SponsorSettingsItem {
  readonly supplierId: string;
  readonly graceDays: number;
  readonly overpaymentPolicy: OverpaymentPolicy;
  readonly isDefault: boolean;
}

export interface SponsorSettingsRequest {
  readonly graceDays: number;
  readonly overpaymentPolicy: OverpaymentPolicy;
}
