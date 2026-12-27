import type { TransactionStatus } from './transaction.model';

/**
 * The money one family received, from the documents that name it (`Finance.Contracts/Families/FamilyPaymentContracts.cs`).
 * An amount is `null` when the caller may not see money (only `Beneficiaries.Sponsorships.View`): show «—», never 0.
 */
export type FamilyPaymentSource = 'Direct' | 'Need' | 'Sponsorship' | 'Loan';

/** One document. A reversed one stays `Approved` with `isReversed`; `counted` = posted and not reversed. */
export interface FamilyPaymentItem {
  readonly transactionId: string;
  readonly number: string;
  readonly date: string;
  readonly source: FamilyPaymentSource;
  readonly fundId: string;
  readonly fundNameAr: string;
  /** The family's own amount: its share of an order for many families. */
  readonly amount: number | null;
  readonly status: TransactionStatus;
  readonly isReversed: boolean;
  readonly counted: boolean;
}

/** `received` (without loans) and `loans` cover the whole period, not the page; `lastMovementOn` ignores the period. */
export interface FamilyPayments {
  readonly familyId: string;
  readonly from: string | null;
  readonly to: string | null;
  readonly received: number | null;
  readonly loans: number | null;
  readonly lastMovementOn: string | null;
  readonly items: readonly FamilyPaymentItem[];
}

/** «ما صُرف للأسر» (`GET /api/finance/reports/family-received`): what each family received in a period, by who paid it. */
export interface FamilyReceivedReport {
  readonly from: string;
  readonly to: string;
  readonly familyId: string | null;
  readonly lines: readonly FamilyReceivedLine[];
  readonly total: number;
}

export interface FamilyReceivedLine {
  readonly familyId: string;
  readonly familyNumber: string;
  readonly familyNameAr: string;
  readonly sponsorshipId: string | null;
  readonly sponsorshipNumber: string | null;
  readonly payerType: 'Program' | 'Sponsor' | 'Association' | 'Mixed';
  readonly payerNameAr: string;
  readonly amount: number;
}
