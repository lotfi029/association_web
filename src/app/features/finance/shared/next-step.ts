import { addDays } from '@util/date';
import { FinancePermissions } from '@core/permissions/permissions';
import type { TransactionDetail, TransactionStatus, TransactionType } from '@data/finance/models/transaction.model';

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
  if (row.type === 'FundTransfer') return !row.accountId;
  if (row.type === 'Income' || row.type === 'Expense') return !row.accountId || !row.categoryId;
  return false;
}

/**
 * A transaction:
 * - waiting and lacking its account, category or amount → «أكمل البيانات» (opens the record; a Draft's form fills it);
 * - a Draft that needs review → «أكمل البيانات»;
 * - otherwise waiting → «ترحيل» (`…Submit`);
 * - approved and flagged for review → «مراجعة» (`…View`: opens the record, where `reviewRoute` clears the flag);
 * - an approved income → «طباعة المستند» (`…View`).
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
  if (row.status === 'Approved' && row.needsReview) {
    return { label: 'مراجعة', action: 'open', permission: FinancePermissions.Transactions.View };
  }
  if (row.status === 'Approved' && row.type === 'Income') {
    return { label: 'طباعة المستند', action: 'print', permission: FinancePermissions.Transactions.View };
  }
  return null;
}

/** What «تمت المراجعة» needs of a document (a `TransactionDetail`). */
export interface ReviewRow {
  readonly type: TransactionType;
  readonly status: TransactionStatus;
  readonly needsReview: boolean;
  readonly loanId?: string | null;
}

/** The review call that applies: a loan collection's own (`LoansApiService.reviewCollection`) or any other document's
 * (`TransactionsApiService.review`), with the permission that call asks for. */
export interface ReviewRoute {
  readonly route: 'collection' | 'transaction';
  readonly permission: string;
}

/**
 * «تمت المراجعة» on a posted, flagged document: a loan collection (an Income with a loan) → `Loans.Manage`; any other,
 * a loan's payout or a collection's reversal included → `Transactions.Reverse`. Null without that permission, and for a
 * document that is not posted (a flagged Draft is completed, not reviewed) or not flagged.
 */
export function reviewRoute(row: ReviewRow, has: Has): ReviewRoute | null {
  if (row.status !== 'Approved' || !row.needsReview) return null;
  const step: ReviewRoute =
    row.loanId && row.type === 'Income'
      ? { route: 'collection', permission: FinancePermissions.Loans.Manage }
      : { route: 'transaction', permission: FinancePermissions.Transactions.Reverse };
  return has(step.permission) ? step : null;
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

/** The settling state of an approved open-amount entry, shown in place of «مُرحّلة»: «مسوّاة» when nothing is left,
 * «مدفوع جزئيًا» / «محصّل جزئيًا» when part is; null for every other row (its own status shows). */
export function entrySettleState(row: EntryStepRow): { readonly label: string; readonly tone: 'success' | 'warning' } | null {
  if (row.status !== 'Approved' || row.openAmount === null) return null;
  if (row.openAmount <= 0) return { label: 'مسوّاة', tone: 'success' };
  if (row.openAmount < row.amount) return { label: row.template === 'OwedToUs' ? 'محصّل جزئيًا' : 'مدفوع جزئيًا', tone: 'warning' };
  return null;
}

/** What an account row needs (an `AccountSummary`). */
export interface AccountStepRow {
  readonly type: string;
  readonly isActive: boolean;
  readonly lastReconciledOn?: string | null;
}

/** A cash box is counted every week; a bank account is checked every month. */
const COUNT_DAYS = 7;
const BANK_CHECK_DAYS = 30;

/** «تحتاج جردًا أو مطابقة»: never checked; a cash box last counted 7 days ago or more; a bank account last checked more
 * than 30 days ago. `today` is a Cairo date (`YYYY-MM-DD`). */
export function needsReconciliation(row: AccountStepRow, today: string): boolean {
  if (!row.isActive) return false;
  if (!row.lastReconciledOn) return true;
  return row.type === 'Cash' ? row.lastReconciledOn <= addDays(today, -COUNT_DAYS) : row.lastReconciledOn < addDays(today, -BANK_CHECK_DAYS);
}

/** An account the finance home asks to check (the dashboard's `StaleAccount`). */
export interface AccountToCheck {
  readonly accountId: string;
  readonly number: string;
  readonly nameAr: string;
  readonly type: string;
  readonly lastReconciled: string | null;
}

/** What the finance home lists. The dashboard waits 30 days for every account, so the cash boxes come from the accounts
 * list, by the rule above; without it (no `Finance.Accounts.View`, or not read yet) the dashboard's own rows stay. */
export function accountsToCheck(
  dashboard: readonly AccountToCheck[],
  accounts: readonly (AccountStepRow & { readonly id: string; readonly number: string; readonly nameAr: string })[] | undefined,
  today: string,
): readonly AccountToCheck[] {
  if (!accounts) return dashboard;
  const boxes = accounts
    .filter((a) => a.type === 'Cash' && needsReconciliation(a, today))
    .map((a) => ({ accountId: a.id, number: a.number, nameAr: a.nameAr, type: a.type, lastReconciled: a.lastReconciledOn ?? null }));
  return [...boxes, ...dashboard.filter((a) => a.type !== 'Cash')];
}

/** «جُردت اليوم» / «طوبقت حتى اليوم»: the API takes no second check of a day, so there is nothing to offer until tomorrow;
 * null when the last check is older, or there is none. */
export function checkedToday(row: Pick<AccountStepRow, 'type' | 'lastReconciledOn'>, today: string): string | null {
  if (!row.lastReconciledOn || row.lastReconciledOn < today) return null;
  return row.type === 'Cash' ? 'جُردت اليوم' : 'طوبقت حتى اليوم';
}

/** Who may count a cash box or check a bank account: it holds every fund's money, so all of them must be open to the caller
 * (403 `Reconciliation.NeedsAllFunds`). */
export function mayCheckAccounts(has: Has): boolean {
  return has(FinancePermissions.Reconciliation.Prepare) && has(FinancePermissions.Funds.AllFunds);
}

/**
 * An account: an active cash box → «جرد خزينة», an active bank account → «مطابقة بنك» (`mayCheckAccounts`,
 * and `…View`: the window reads the check it makes); `urgent` when it needs one. An inactive account, or
 * one already checked today, has nothing.
 */
export function accountNextStep(row: AccountStepRow, has: Has, today: string): (NextStep & { readonly urgent: boolean }) | null {
  if (!row.isActive || !mayCheckAccounts(has) || !has(FinancePermissions.Reconciliation.View)) return null;
  if (checkedToday(row, today)) return null;
  return {
    label: row.type === 'Cash' ? 'جرد خزينة' : 'مطابقة بنك',
    action: 'reconcile',
    permission: FinancePermissions.Reconciliation.Prepare,
    urgent: needsReconciliation(row, today),
  };
}

/** What a reconciliation row needs (a `ReconciliationSummary`). */
export interface ReconciliationStepRow {
  readonly kind: string;
  readonly status: string;
  readonly difference: number | null;
}

/**
 * A reconciliation: a Draft → «أدخل العد» (a cash count) / «أدخل رصيد الكشف» (a bank statement); one left
 * PendingApproval from before NOAPP → «ترحيل الفرق». Both open it (`mayCheckAccounts`). Approved or
 * cancelled: nothing.
 */
export function reconciliationNextStep(row: ReconciliationStepRow, has: Has): NextStep | null {
  const permission = FinancePermissions.Reconciliation.Prepare;
  if (!mayCheckAccounts(has)) return null;
  if (row.status === 'Draft') return { label: row.kind === 'CashCount' ? 'أدخل العد' : 'أدخل رصيد الكشف', action: 'open', permission };
  if (row.status === 'PendingApproval') return { label: 'ترحيل الفرق', action: 'open', permission };
  return null;
}

/** An approved reconciliation reads «بفرق» or «بلا فرق» (derived from `difference`); null for any other row. */
export function reconciliationResult(row: ReconciliationStepRow): 'WithDifference' | 'Matched' | null {
  if (row.status !== 'Approved' || row.difference === null) return null;
  return row.difference === 0 ? 'Matched' : 'WithDifference';
}

/** What a loan row needs (`LoanListItem` / the loan page). */
export interface LoanStepRow {
  /** LoanStatus: Draft / AwaitingApproval / PayoutPending / Active / Paid / WrittenOff / Cancelled. */
  readonly status: string;
}

/**
 * A loan's next step: a Draft is paid out («صرف القرض», Loans.Manage); an existing loan, or one left AwaitingApproval from
 * before NOAPP, is activated («تفعيل القرض», Loans.Manage or Loans.Setup, as its call); a payout left unposted is looked
 * at («أكمل القرض», Loans.Manage). The three open the loan's window, whose own button does it. An Active loan takes a
 * collection («تحصيل قسط», Loans.Collect); a paid, written-off or cancelled loan has none.
 */
export function loanNextStep(row: LoanStepRow, has: Has): NextStep | null {
  const L = FinancePermissions.Loans;
  if (row.status === 'Draft') return has(L.Manage) ? { label: 'صرف القرض', action: 'payout', permission: L.Manage } : null;
  if (row.status === 'AwaitingApproval') {
    const permission = [L.Manage, L.Setup].find((p) => has(p));
    return permission ? { label: 'تفعيل القرض', action: 'activate', permission } : null;
  }
  if (row.status === 'PayoutPending') return has(L.Manage) ? { label: 'أكمل القرض', action: 'open', permission: L.Manage } : null;
  if (row.status === 'Active') return has(L.Collect) ? { label: 'تحصيل قسط', action: 'collect', permission: L.Collect } : null;
  return null;
}

/** What a collection row needs (`LoanCollectionRow`): its document's status. */
export interface CollectionStepRow {
  readonly status: TransactionStatus;
  readonly reversed: boolean;
}

/** A collection saved as a Draft (or left PendingApproval) is posted from its document («ترحيل», Transactions.Submit). */
export function collectionNextStep(row: CollectionStepRow, has: Has): NextStep | null {
  if (row.reversed || !isWaiting(row.status)) return null;
  const T = FinancePermissions.Transactions;
  return has(T.Submit) && has(T.View) ? { label: 'ترحيل', action: 'post', permission: T.Submit } : null;
}

/** A Draft that may stand on another fund. A loan's, a sponsorship's and a settlement's fund is their record's, a transfer
 * between funds names both of its own, a correction's is the fund it corrects. The API decides the same. */
export function movesFund(d: Pick<TransactionDetail, 'type' | 'status' | 'source' | 'loanId' | 'settlesEntryId' | 'isInterFund'>): boolean {
  return d.status === 'Draft' && (d.type === 'Income' || d.type === 'Expense' || (d.type === 'Transfer' && !d.isInterFund)) && !d.loanId && !d.settlesEntryId && d.source !== 'Sponsorships';
}
