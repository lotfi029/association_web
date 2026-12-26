import { FinancePermissions } from '@core/permissions/permissions';
import type { FinanceDashboard, FinanceFundBalance } from '@data/finance/models/finance-dashboard.model';
import type { LoanGroupRow } from '@data/finance/models/loan.model';
import type { AccountToCheck } from '../shared/next-step';
import { missingFields, type PostingFields } from '../transactions/document-story';

/** What the finance home says, as pure functions of what the API sent. */

export interface MoneyNow {
  readonly bank: number;
  readonly cash: number;
  /** How many bank accounts and cash boxes hold it. */
  readonly banks: number;
  readonly boxes: number;
}

/** Bank and cash, each its own figure and never added up; null when no fund is in the person's scope (never 0). */
export function moneyNow(d: FinanceDashboard | undefined): MoneyNow | null {
  if (!d || d.funds.length === 0) return null;
  // Two funds with money on one account list it twice.
  const count = (type: string): number => new Set(d.funds.flatMap((f) => f.accounts.filter((a) => a.type === type).map((a) => a.accountId))).size;
  return { bank: d.bankTotal, cash: d.cashTotal, banks: count('Bank'), boxes: count('Cash') };
}

/** The funds whose whole balance is below zero (one part alone may be: choice 1), the lowest first. */
export function fundsBelowZero(d: FinanceDashboard | undefined): readonly FinanceFundBalance[] {
  return (d?.funds ?? []).filter((f) => f.total < 0).sort((a, b) => a.total - b.total);
}

/** What a waiting document still lacks before a post, by the names of its fields; a hidden amount is not a missing one. */
export function missingOf(row: PostingFields): readonly string[] {
  return missingFields(row)
    .filter((m) => m.field !== 'amount' || row.amount !== null)
    .map((m) => m.label);
}

export interface DocStep {
  readonly label: string;
  /** `post`: at once; `complete`: its window, at the first missing field; `open`: its window. */
  readonly action: 'post' | 'complete' | 'open';
}

/** The one button of a waiting document (choice 10). */
export function docStep(row: PostingFields & { readonly needsReview: boolean }, has: (permission: string) => boolean): DocStep {
  if (!has(FinancePermissions.Transactions.Submit)) return { label: 'فتح', action: 'open' };
  if (missingOf(row).length) return { label: 'إكمال', action: 'complete' };
  return row.needsReview ? { label: 'مراجعة', action: 'open' } : { label: 'ترحيل', action: 'post' };
}

export interface CheckReminder {
  readonly account: AccountToCheck;
  /** The others of its kind that are due too. */
  readonly more: number;
}

/** The account of this kind that waited longest (one never checked comes first), of those due a check. */
export function oldestCheck(rows: readonly AccountToCheck[], type: 'Cash' | 'Bank'): CheckReminder | null {
  const due = rows.filter((a) => a.type === type).sort((a, b) => (a.lastReconciled ?? '').localeCompare(b.lastReconciled ?? ''));
  return due.length ? { account: due[0], more: due.length - 1 } : null;
}

/** How many loans are late. A borrower may have two, so this may be more than the late borrowers. */
export const lateLoans = (d: { readonly byCenter: readonly Pick<LoanGroupRow, 'late'>[] }): number => d.byCenter.reduce((n, c) => n + c.late, 0);
