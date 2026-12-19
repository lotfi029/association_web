import { FinancePermissions } from '@core/permissions/permissions';
import type { TransactionStatus, TransactionType } from '@data/finance/models/transaction.model';

/**
 * FRD «الخطوة التالية»: the one action that moves a row forward, or null when there is nothing to do. Pure functions,
 * one per record kind; the list shows the action only when the user holds `permission` (`has`), so a button never ends
 * in a 403. `action` is the page's verb: what the button does there.
 */
export interface NextStep {
  readonly label: string;
  readonly action: string;
  readonly permission: string;
}

type Has = (permission: string) => boolean;

/** What a transaction row needs (a `TransactionSummary` or a `TransactionDetail`). */
export interface TransactionStepRow {
  readonly type: TransactionType;
  readonly status: TransactionStatus;
  readonly amount: number;
  readonly accountId: string | null;
  readonly categoryId: string | null;
  readonly fromAccountId: string | null;
  readonly toAccountId: string | null;
  readonly needsReview: boolean;
}

/** A document that can still be posted: a Draft, or a PendingApproval left from before NOAPP (submit posts it). */
export function isWaiting(status: TransactionStatus): boolean {
  return status === 'Draft' || status === 'PendingApproval';
}

/** The waiting document still lacks what a post needs (a system vendor-receipt Draft: no account yet, amount 0). */
export function lacksPostingData(row: TransactionStepRow): boolean {
  if (!(row.amount > 0)) return true;
  if (row.type === 'Transfer') return !row.fromAccountId || !row.toAccountId;
  if (row.type === 'Income' || row.type === 'Expense') return !row.accountId || !row.categoryId;
  return false;
}

/**
 * A transaction:
 * - waiting and lacking its account, category or amount → «أكمل البيانات» (opens the record; a Draft's form fills it);
 * - a Draft that needs review → «أكمل البيانات»;
 * - otherwise waiting → «ترحيل» (`…Submit`);
 * - an approved income → «طباعة الإيصال» (`…View`).
 */
export function transactionNextStep(row: TransactionStepRow, has: Has): NextStep | null {
  const step = transactionStep(row);
  return step && has(step.permission) ? step : null;
}

function transactionStep(row: TransactionStepRow): NextStep | null {
  if (isWaiting(row.status)) {
    if (lacksPostingData(row) || (row.status === 'Draft' && row.needsReview)) {
      return { label: 'أكمل البيانات', action: 'open', permission: FinancePermissions.Transactions.View };
    }
    return { label: 'ترحيل', action: 'post', permission: FinancePermissions.Transactions.Submit };
  }
  if (row.status === 'Approved' && row.type === 'Income') {
    return { label: 'طباعة الإيصال', action: 'print', permission: FinancePermissions.Transactions.View };
  }
  return null;
}
