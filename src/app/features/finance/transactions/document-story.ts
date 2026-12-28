import { money } from '@core/format/format';
import { FinancePermissions } from '@core/permissions/permissions';
import type { TransactionDetail, TransactionHistoryItem, TransactionType } from '@data/finance/models/transaction.model';
import { enumLabel } from '@util/enum-labels';
import { isWaiting } from '../shared/next-step';
import { changedColumnNames, changedColumns } from './transaction-labels';
import { type FundNode, isPocket, needsProgram } from '@util/fund-tree';

/**
 * What a money document's window says, as pure functions of what the API sent: the path of the money, the timeline, what
 * a draft lacks and whether «عكس» is offered. Nothing here guesses: a name the API left out is «—», and a person or a
 * time it did not give is left out of the step.
 */

const UNKNOWN = '—';
const SYSTEM = 'النظام';

/** One stop of the path: its kind («الصندوق», «الحساب», «الطرف»), its name, and the fund of a transfer's account. */
export interface PathStop {
  readonly what: string;
  readonly name: string;
  readonly detail: string | null;
}

export interface MoneyPath {
  readonly from: PathStop;
  readonly via: PathStop;
  readonly to: PathStop;
}

const stop = (what: string, name: string | null | undefined, detail: string | null = null): PathStop => ({ what, name: name?.trim() || UNKNOWN, detail });

/** Who the money came from or went to: the supplier, else the family, else the free text, else the loan's borrower. */
function documentParty(d: TransactionDetail): string | null {
  const named = d.type === 'Income' ? (d.sourceSupplierNameAr ?? d.sourceText) : (d.payeeSupplierNameAr ?? d.payeeFamilyNameAr ?? d.payeeText);
  return named ?? d.borrowerName ?? null;
}

/** The other fund of a payment the general one completed. */
function restFrom(d: TransactionDetail): string | null {
  const part = d.linked?.find((l) => !l.isWhole && l.type === 'FundTransfer');
  return part ? `ومعه ${part.fundNameAr ?? UNKNOWN}: ${money(part.amount)}` : null;
}

/** From which fund, through which account, to whom. A reversal is its original the other way round. */
export function moneyPath(d: TransactionDetail, original?: TransactionDetail | null): MoneyPath {
  const fund = stop('الصندوق', d.fundNameAr);
  const account = stop('الحساب', d.accountNameAr);
  switch (d.type) {
    case 'Income':
      return { from: stop('الطرف', documentParty(d)), via: account, to: fund };
    case 'Expense':
      return { from: { ...fund, detail: restFrom(d) }, via: account, to: stop('الطرف', documentParty(d)) };
    case 'FundTransfer':
      return { from: fund, via: account, to: stop('الصندوق', d.toFundNameAr) };
    case 'Transfer':
      return d.isInterFund
        ? {
            from: stop('الحساب', d.fromAccountNameAr, d.fundNameAr ?? UNKNOWN),
            via: stop('التحويل', 'بين صندوقين'),
            to: stop('الحساب', d.toAccountNameAr, d.toFundNameAr ?? UNKNOWN),
          }
        : { from: stop('الحساب', d.fromAccountNameAr), via: fund, to: stop('الحساب', d.toAccountNameAr) };
    case 'Adjustment': {
      const difference = stop('البند', d.categoryNameAr);
      return d.adjustmentSign !== null && d.adjustmentSign < 0 ? { from: fund, via: account, to: difference } : { from: difference, via: account, to: fund };
    }
    case 'Reversal': {
      if (!original || original.type === 'Reversal') return { from: stop('', null), via: account, to: stop('', null) };
      const path = moneyPath(original);
      return { from: path.to, via: path.via, to: path.from };
    }
  }
}

/** The document's amount: «—» when the caller may not see it, «لم يُحدَّد» on a draft that has none yet. */
export function amountText(amount: number | null): string {
  if (amount === null) return UNKNOWN;
  return amount > 0 ? money(amount) : 'لم يُحدَّد';
}

/** What `missingFields` reads: a document, or the draft's form. */
export interface PostingFields {
  readonly type: TransactionType;
  readonly date: string;
  readonly amount: number | null;
  readonly accountId: string | null;
  readonly categoryId: string | null;
  readonly fromAccountId: string | null;
  readonly toAccountId: string | null;
  /** Undefined: the fund is not the user's to pick. */
  readonly fundId?: string | null;
  readonly toFundId?: string | null;
}

/** A field a post still asks for: its key (`data-field` in the form) and what it is called. */
export interface MissingField {
  readonly field: Exclude<keyof PostingFields, 'type'> | 'supplierId' | 'notes';
  readonly label: string;
}

/** What a post still asks for (the same rules as `lacksPostingData`). */
export function missingFields(f: PostingFields): readonly MissingField[] {
  const out: MissingField[] = [];
  if (f.type === 'FundTransfer') {
    if (!f.fundId) out.push({ field: 'fundId', label: 'من صندوق' });
    if (!f.toFundId) out.push({ field: 'toFundId', label: 'إلى صندوق' });
    if (!f.accountId) out.push({ field: 'accountId', label: 'الحساب' });
  }
  if (f.type === 'Transfer') {
    if (!f.fromAccountId) out.push({ field: 'fromAccountId', label: 'من حساب' });
    if (!f.toAccountId) out.push({ field: 'toAccountId', label: 'إلى حساب' });
  }
  if (f.type === 'Income' || f.type === 'Expense') {
    if (!f.accountId) out.push({ field: 'accountId', label: 'الحساب' });
    if (!f.categoryId) out.push({ field: 'categoryId', label: 'البند' });
  }
  if (f.type !== 'FundTransfer' && f.fundId === null) out.push({ field: 'fundId', label: 'الصندوق' });
  if (!f.amount || f.amount <= 0) out.push({ field: 'amount', label: 'المبلغ' });
  if (!f.date) out.push({ field: 'date', label: 'التاريخ' });
  return out;
}

/** What a document typed by hand still needs because of the funds chosen in it: the program inside «صندوق الكفالات», the sponsor of money
 * into a program's pocket, the reason of money out of one, and the permission to take it (`Finance.Funds.AllowNegative`). */
export function pocketMissing(
  funds: readonly FundNode[],
  f: { readonly type: TransactionType; readonly fundId: string | null; readonly toFundId: string | null; readonly supplierId: string | null; readonly notes: string },
  mayTake: boolean,
): readonly MissingField[] {
  const out: MissingField[] = [];
  if (needsProgram(funds, f.fundId)) out.push({ field: 'fundId', label: 'البرنامج داخل الصندوق' });
  if (f.type === 'FundTransfer' && needsProgram(funds, f.toFundId)) out.push({ field: 'toFundId', label: 'البرنامج داخل الصندوق الآخر' });
  if (!isPocket(funds, f.fundId)) return out;
  if (f.type === 'Income' && !f.supplierId) out.push({ field: 'supplierId', label: 'اسم الكفيل' });
  const takes = f.type === 'Expense' || f.type === 'FundTransfer';
  if (takes && !mayTake) out.push({ field: 'fundId', label: 'صلاحية إخراج المال من جيب برنامج' });
  if (takes && !f.notes.trim()) out.push({ field: 'notes', label: 'سبب خروج المال من جيب البرنامج' });
  return out;
}

/** One step of the timeline. */
export interface DocumentStep {
  readonly key: 'created' | 'edited' | 'file' | 'sent' | 'posted' | 'reviewed' | 'rejected' | 'cancelled' | 'reversed';
  readonly title: string;
  /** Null when the API does not say. */
  readonly by: string | null;
  readonly atUtc: string | null;
  readonly note: string | null;
  /** The document's file came with this step. */
  readonly file: boolean;
  readonly other: { readonly id: string; readonly number: string; readonly link: 'reverses' | 'reversed-by' } | null;
}

/** The columns a person edits on a draft. */
const CONTENT = new Set([
  'Amount', 'Date', 'FundId', 'ToFundId', 'AccountId', 'FromAccountId', 'ToAccountId', 'CategoryId', 'PaymentMethod', 'SourceSupplierId', 'SourceText',
  'PayeeSupplierId', 'PayeeFamilyId', 'PayeeBeneficiaryId', 'PayeeText', 'Reference', 'Notes',
]);
const FILE = new Set(['AttachmentPath', 'AttachmentFileName']);
/** A send this close to the post is the post itself: one press does both. */
const SAME_PRESS_MS = 60_000;

interface Change {
  readonly row: TransactionHistoryItem;
  readonly columns: readonly string[];
}

const at = (atUtc: string | null): number => (atUtc ? Date.parse(atUtc) : 0);
const because = (reason: string | null | undefined): string | null => (reason ? `السبب: ${reason}` : null);
const isEdit = (change: Change): boolean => change.columns.some((c) => CONTENT.has(c));
const latest = (changes: readonly Change[]): Change | null => changes.reduce<Change | null>((last, c) => (last && at(last.row.atUtc) >= at(c.row.atUtc) ? last : c), null);
/** Who a history row names; a row without an employee is the system's own. */
const person = (row: TransactionHistoryItem): string | null => row.employeeNameAr ?? (row.employeeId === null ? SYSTEM : null);

function madeAs(d: TransactionDetail): string {
  if (d.type === 'Reversal') return 'أُنشئ عكسًا للمستند';
  return !d.source || d.source === 'Manual' ? 'أُنشئ المستند' : `وصل من ${enumLabel('transactionSource', d.source)}`;
}

/** The timeline, oldest first: from the step that made the document to its posting and any reversal. `related` is the
 * document it reverses or is reversed by, once read. */
export function documentSteps(d: TransactionDetail, history: readonly TransactionHistoryItem[], related: TransactionDetail | null): readonly DocumentStep[] {
  const step = (key: DocumentStep['key'], title: string, by: string | null, atUtc: string | null, more: Partial<DocumentStep> = {}): DocumentStep => ({
    key, title, by, atUtc, note: null, file: false, other: null, ...more,
  });
  const who = (status: string): string | null => {
    const row = history.filter((h) => h.kind === 'Status' && h.toStatus === status).at(-1);
    return row ? person(row) : null;
  };
  const changes = history
    .filter((h) => h.kind === 'Audit' && h.auditAction === 'Update')
    .map((row): Change => ({ row, columns: changedColumns(row) }))
    .filter((c) => !c.columns.includes('Status'));
  // A row names the file's columns whether the file came or went; the last one brought the file the document has now.
  const broughtFile = d.hasAttachment ? latest(changes.filter((c) => c.columns.some((name) => FILE.has(name)))) : null;

  const reversal = d.type === 'Reversal';
  const created = step('created', madeAs(d), d.createdByNameAr ?? (d.createdBy === null && d.isSystemGenerated ? SYSTEM : null), d.createdAtUtc, {
    note: reversal ? because(d.reversalReason) : null,
    file: d.hasAttachment && !broughtFile,
    other: reversal && d.reversesTransactionId && d.reversesNumber ? { id: d.reversesTransactionId, number: d.reversesNumber, link: 'reverses' } : null,
  });

  const later: DocumentStep[] = [];
  for (const c of changes) {
    const file = c === broughtFile;
    if (isEdit(c)) later.push(step('edited', 'عُدّلت المسودة', person(c.row), c.row.atUtc, { note: changedColumnNames(c.row), file }));
    else if (file) later.push(step('file', 'أُرفق الملف', person(c.row), c.row.atUtc, { file }));
  }
  const onePress = !!d.submittedAtUtc && !!d.approvedAtUtc && Math.abs(at(d.approvedAtUtc) - at(d.submittedAtUtc)) < SAME_PRESS_MS;
  if (d.submittedAtUtc && !onePress) later.push(step('sent', 'أُرسل للترحيل', who('PendingApproval'), d.submittedAtUtc));
  if (d.approvedAtUtc) {
    later.push(step('posted', 'رُحّل', d.approvedByNameAr ?? who('Approved'), d.approvedAtUtc));
    // The flag is clear now, so its last change after the post cleared it.
    const cleared = d.needsReview ? null : latest(changes.filter((c) => c.columns.includes('NeedsReview') && !isEdit(c) && at(c.row.atUtc) > at(d.approvedAtUtc)));
    if (cleared) later.push(step('reviewed', 'تمت المراجعة', person(cleared.row), cleared.row.atUtc));
  }
  if (d.rejectedAtUtc) later.push(step('rejected', 'رُفض', who('Rejected'), d.rejectedAtUtc, { note: because(d.rejectReason) }));
  if (d.cancelledAtUtc) later.push(step('cancelled', 'أُلغي', who('Cancelled'), d.cancelledAtUtc, { note: because(d.cancelReason) }));
  later.sort((a, b) => at(a.atUtc) - at(b.atUtc));

  if (d.reversedByTransactionId) {
    const waits = !!related && isWaiting(related.status);
    later.push(
      step('reversed', waits ? 'ينتظر الترحيل مستند عكسه' : 'عُكس بالمستند', waits ? null : (related?.approvedByNameAr ?? null), waits ? null : (related?.approvedAtUtc ?? null), {
        note: because(related?.reversalReason),
        other: d.reversedByNumber ? { id: d.reversedByTransactionId, number: d.reversedByNumber, link: 'reversed-by' } : null,
      }),
    );
  }
  return [created, ...later];
}

/** «عكس» on a posted document: offered (`posts`: in one step), refused with the server's reason, or held back because
 * the caller may not post. Null: nothing to show. */
export type ReverseState =
  | { readonly kind: 'ready'; readonly posts: boolean }
  | { readonly kind: 'blocked'; readonly message: string }
  | { readonly kind: 'needs-submit' };

export function reverseState(d: TransactionDetail, has: (permission: string) => boolean): ReverseState | null {
  if (d.status !== 'Approved' || !has(FinancePermissions.Transactions.Reverse)) return null;
  // An API from before the one-step reversal says nothing: the page's own rules, and a Draft reversal.
  if (d.reverseBlocked === undefined) return d.type === 'Reversal' || d.reversedByTransactionId ? null : { kind: 'ready', posts: false };
  if (d.reverseBlocked) return { kind: 'blocked', message: d.reverseBlocked.message };
  return has(FinancePermissions.Transactions.Submit) ? { kind: 'ready', posts: true } : { kind: 'needs-submit' };
}
