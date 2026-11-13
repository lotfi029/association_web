/**
 * SPM (plan §6): the monthly sponsorship model's wire shapes - one-to-one with the API's
 * `Finance.Contracts/Sponsorships/SponsorMonthContracts.cs` and `Beneficiaries.Contracts/SponsorshipNeedContracts.cs`.
 * Months travel as ISO dates (the first of the month: `2026-11-01`).
 */

/** Plan §2: `Current` / `Stay` / `Next`, or `Manual` (a month the user picked). */
export type ShownMonthKind = 'Current' | 'Stay' | 'Next' | 'Manual';

/** UI spec §1 sponsor status: «لا مطلوب» · «مدفوع» · «جزئي» · «لم يدفع · متأخر» · «لم يدفع بعد». */
export type SponsorMonthStatus = 'None' | 'Paid' | 'Partial' | 'Late' | 'Unpaid';

export interface SponsorMonthDashboard {
  readonly month: string;
  readonly monthAr: string;
  readonly kind: ShownMonthKind;
  readonly reasonAr: string;
  readonly defaultMonth: string;
  readonly defaultMonthAr: string;
  readonly defaultReasonAr: string;
  readonly switchDay: number;
  readonly required: number;
  /** Σ per sponsor min(paid, required) (M5). */
  readonly paid: number;
  /** Σ positive sponsor balances. */
  readonly balances: number;
  /** paid + balances. */
  readonly available: number;
  readonly remaining: number;
  readonly pendingPayments: number;
  readonly percent: number;
  readonly sponsors: number;
  readonly householdsWithSponsors: number;
  readonly householdsWithoutSponsor: number;
  readonly waitingLines: number;
  /** S2: installment-model sponsorships the month does not include. */
  readonly legacyActive: number;
  /** RVF: unpaid earlier months of the sponsors in scope, carried forward (and how many sponsors owe them). */
  readonly arrears?: number;
  readonly sponsorsWithArrears?: number;
}

export interface SponsorMonthRow {
  readonly supplierId: string;
  readonly nameAr: string;
  readonly supplierType: string;
  readonly phone: string | null;
  readonly isActive: boolean;
  readonly month: string;
  readonly monthAr: string;
  readonly monthKind: ShownMonthKind;
  readonly reasonAr: string;
  /** The completed current month when `monthKind` is `Next` («دفع نوفمبر كاملًا»). */
  readonly paidMonthAr: string | null;
  readonly required: number;
  readonly households: number;
  readonly paid: number;
  /** «قيد الاعتماد» part of the month (M3). */
  readonly pendingCredits: number;
  readonly remaining: number;
  /** What the month can still take: required − counted − pending (M3). */
  readonly available: number;
  readonly balance: number;
  readonly pendingPayments: number;
  readonly lastPaymentDate: string | null;
  readonly status: SponsorMonthStatus;
  readonly statusAr: string;
  readonly percent: number;
  readonly graceDays: number;
  readonly sponsorships: number;
  readonly legacySponsorships: number;
  /** RVF: the sponsor's unpaid earlier months, carried forward. */
  readonly arrears?: number;
}

export interface SponsorMonthHousehold {
  readonly sponsorshipId: string;
  readonly number: string;
  readonly familyId: string;
  readonly familyNumber: string;
  readonly familyNameAr: string;
  readonly beneficiaryId: string | null;
  readonly beneficiaryNameAr: string | null;
  readonly needLineId: string | null;
  readonly needCategoryNameAr: string | null;
  readonly needAmount: number | null;
  readonly monthlyAmount: number;
  readonly status: string;
}

export type CreditSource = 'Payment' | 'Balance' | 'Opening';
export type CreditState = 'Counted' | 'Pending' | 'Void';

export interface SponsorMonthCreditItem {
  readonly id: string;
  readonly month: string;
  readonly amount: number;
  readonly source: CreditSource;
  readonly state: CreditState;
  readonly transactionId: string | null;
  readonly transactionNumber: string | null;
  readonly date: string;
  readonly createdAtUtc: string;
}

export interface SponsorMonthDetail {
  readonly sponsor: SponsorMonthRow;
  readonly households: readonly SponsorMonthHousehold[];
  readonly credits: readonly SponsorMonthCreditItem[];
}

export interface SponsorPastMonth {
  readonly month: string;
  readonly monthAr: string;
  readonly required: number;
  readonly paid: number;
  readonly remaining: number;
  readonly status: SponsorMonthStatus;
  readonly statusAr: string;
}

export interface SponsorLedgerLine {
  readonly kind: 'Payment' | 'Credit';
  readonly id: string;
  readonly date: string;
  readonly atUtc: string;
  readonly number: string | null;
  readonly amount: number;
  /** Payment: Approved / Pending / Reversed / Rejected / Cancelled; Credit: Counted / Pending / Void / Cancelled. */
  readonly state: string;
  readonly month: string | null;
  readonly source: CreditSource | null;
  readonly balanceAfter: number;
  readonly canCancel: boolean;
}

export interface WaitingSponsorshipNeed {
  readonly lineId: string;
  readonly familyId: string;
  readonly familyNumber: string;
  readonly familyNameAr: string;
  readonly beneficiaryId: string | null;
  readonly beneficiaryNameAr: string | null;
  readonly categoryId: string;
  readonly categoryNameAr: string;
  readonly needAmount: number;
  readonly covered: number;
  readonly uncovered: number;
  /** `Urgent` | `Normal`. */
  readonly priority: string;
  readonly waitingDays: number;
  readonly since: string;
}

export interface SponsorPaymentRequest {
  readonly amount: number;
  readonly date: string;
  readonly accountId: string;
  readonly paymentMethod: string | null;
  readonly reference: string | null;
  readonly notes: string | null;
  readonly month: string | null;
  readonly monthAmount: number;
}

export interface SponsorPaymentResult {
  readonly transactionId: string;
  readonly number: string;
  readonly creditId: string | null;
}

export interface CreateMonthlySponsorshipRequest {
  readonly model: 2;
  readonly sponsorSupplierId: string;
  readonly familyId: string;
  readonly beneficiaryId: string | null;
  readonly fundId: string | null;
  readonly categoryId: string | null;
  readonly monthlyAmount: number;
  readonly startMonth: string;
  readonly endMonth: string | null;
  readonly needLineId: string | null;
  readonly markNeedSponsored: boolean;
  readonly notes: string | null;
}

export interface CreatedSponsorship {
  readonly id: string;
  readonly number: string;
}

/** SPM S2: `GET /api/finance/sponsorship-needs/family/{familyId}` - the household's sponsorship lines with their coverage. */
export interface FamilySponsorshipLine {
  readonly lineId: string;
  readonly beneficiaryId: string | null;
  readonly beneficiaryNameAr: string | null;
  readonly categoryId: string;
  readonly categoryNameAr: string;
  readonly needAmount: number;
  readonly covered: number;
  readonly uncovered: number;
  /** Open / Waiting / InProgress («مكفول») / Fulfilled / Cancelled. */
  readonly status: string;
  readonly priority: string;
  readonly since: string;
}
