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

/** What an entry row needs (an `EntryItem`). */
export interface EntryStepRow {
  readonly template: string;
  readonly status: string;
  readonly amount: number;
  readonly openAmount: number | null;
  readonly loanId?: string | null;
  readonly isSystemGenerated?: boolean;
}

/** The templates that leave an amount open: we owe it (a bill, payroll dues) or it is owed to us. */
const WE_OWE_TEMPLATES = ['Bill', 'Payroll'];

/**
 * An entry:
 * - a Draft → «أكمل وثبّت» (opens it; `Entries.Free` for the free / forgive templates, else `Entries.Create`);
 * - a Pending left from before NOAPP → «ترحيل» (the same submit);
 * - approved with an amount still open: a bill → «سجّل الدفع», owed to us → «سجّل التحصيل» (`Transactions.Create`, the
 *   settling document); a loan's owed amount is collected from the loans screens, so it has no step here.
 */
export function entryNextStep(row: EntryStepRow, has: Has): NextStep | null {
  const step = entryStep(row);
  return step && has(step.permission) ? step : null;
}

function entryStep(row: EntryStepRow): NextStep | null {
  const write = ['Free', 'Forgive'].includes(row.template) ? FinancePermissions.Entries.Free : FinancePermissions.Entries.Create;
  if (row.status === 'Draft') return row.isSystemGenerated ? null : { label: 'أكمل وثبّت', action: 'open', permission: write };
  if (row.status === 'Pending') return { label: 'ترحيل', action: 'post', permission: write };
  if (row.status === 'Approved' && (row.openAmount ?? 0) > 0) {
    if (WE_OWE_TEMPLATES.includes(row.template)) return { label: 'سجّل الدفع', action: 'pay', permission: FinancePermissions.Transactions.Create };
    if (row.template === 'OwedToUs' && !row.loanId) return { label: 'سجّل التحصيل', action: 'collect', permission: FinancePermissions.Transactions.Create };
  }
  return null;
}

/** The settling state of an approved open-amount entry, shown in place of «معتمدة»: «مسوّاة» when nothing is left,
 * «مدفوع جزئيًا» / «محصّل جزئيًا» when part is; null for every other row (its own status shows). */
export function entrySettleState(row: EntryStepRow): { readonly label: string; readonly tone: 'success' | 'warning' } | null {
  if (row.status !== 'Approved' || row.openAmount === null) return null;
  if (row.openAmount <= 0) return { label: 'مسوّاة', tone: 'success' };
  if (row.openAmount < row.amount) return { label: row.template === 'OwedToUs' ? 'محصّل جزئيًا' : 'مدفوع جزئيًا', tone: 'warning' };
  return null;
}
