import type { PillVariant } from '@ui/pill/pill';
import { enumLabel } from '@util/enum-labels';
import type { TransactionHistoryItem, TransactionSummary } from '@data/finance/models/transaction.model';

/** Prototype `ftP` / `FTT`: the document type as a coloured pill. */
export function typePill(type: string): { readonly variant: PillVariant; readonly label: string } {
  const variant: PillVariant =
    type === 'Income' ? 'success' : type === 'Expense' ? 'danger' : type === 'Transfer' ? 'info' : type === 'Reversal' ? 'archived' : 'warning';
  return { variant, label: enumLabel('transactionType', type) };
}

/** Prototype `fsP` / `FST`: the status as a pill. */
export function statusPill(status: string): { readonly variant: PillVariant; readonly label: string } {
  const variant: PillVariant =
    status === 'Approved' ? 'success' : status === 'PendingApproval' ? 'warning' : status === 'Rejected' ? 'danger' : 'archived';
  return { variant, label: enumLabel('transactionStatus', status) };
}

/** The register's «الحساب / الصندوق» cell: the account (or «من ← إلى» for a transfer), «لم يُحدد» for a draft without one. */
export function accountCell(row: TransactionSummary): string {
  if (row.type === 'Transfer') return `${row.fromAccountNameAr ?? '—'} ← ${row.toAccountNameAr ?? '—'}`;
  return row.accountNameAr ?? 'لم يُحدد';
}

/** The fund line under it (the two funds of an inter-fund transfer). */
export function fundCell(row: TransactionSummary, toFundName: string | null): string {
  return row.isInterFund && toFundName ? `${row.fundNameAr} ← ${toFundName}` : row.fundNameAr;
}

/** Local Arabic for the audit rows of the history (`shared.audit_logs` action names and the document's columns) — not
 * in `util/enum-labels.ts` (W9 may not edit it; reported for W12). An unknown column is only counted, never shown. */
const AUDIT_ACTION: Readonly<Record<string, string>> = { Create: 'إنشاء', Insert: 'إنشاء', Update: 'تعديل', Delete: 'حذف' };
const AUDIT_COLUMN: Readonly<Record<string, string>> = {
  Amount: 'المبلغ',
  Date: 'التاريخ',
  AccountId: 'الحساب',
  FromAccountId: 'حساب المصدر',
  ToAccountId: 'حساب الوجهة',
  CategoryId: 'البند',
  PaymentMethod: 'طريقة الدفع',
  SourceSupplierId: 'المصدر',
  SourceText: 'المصدر',
  PayeeSupplierId: 'المستفيد',
  PayeeBeneficiaryId: 'الأسرة',
  PayeeFamilyId: 'الأسرة',
  PayeeText: 'المستفيد',
  Reference: 'المرجع',
  Notes: 'الملاحظات',
  Status: 'الحالة',
  ApprovedBy: 'الترحيل',
  ApprovedAtUtc: 'الترحيل',
  SubmittedBy: 'الإرسال',
  SubmittedAtUtc: 'الإرسال',
  RejectedBy: 'الرفض',
  RejectedAtUtc: 'الرفض',
  RejectReason: 'الرفض',
  CancelledBy: 'الإلغاء',
  CancelledAtUtc: 'الإلغاء',
  CancelReason: 'الإلغاء',
  AttachmentPath: 'المرفق',
  AttachmentFileName: 'المرفق',
  NeedsReview: 'المراجعة',
  NeedsReviewReason: 'المراجعة',
  ReversedByTransactionId: 'العكس',
};

/** One history line in Arabic: «من ← إلى» for a status change, «تعديل: المبلغ، الحساب» for an audit row. */
export function auditLine(item: TransactionHistoryItem): string {
  if (item.kind === 'Status') {
    const from = item.fromStatus ? enumLabel('transactionStatus', item.fromStatus) : '—';
    return `${from} ← ${enumLabel('transactionStatus', item.toStatus)}`;
  }
  const action = AUDIT_ACTION[item.auditAction ?? ''] ?? 'تعديل';
  const names = changedColumnNames(item);
  return names ? `${action}: ${names}` : action;
}

/** The columns an audit row changed, by their stored names. */
export function changedColumns(item: TransactionHistoryItem): readonly string[] {
  try {
    const parsed: unknown = item.changedColumns ? JSON.parse(item.changedColumns) : [];
    return Array.isArray(parsed) ? parsed.filter((c): c is string => typeof c === 'string') : [];
  } catch {
    return [];
  }
}

/** The same in Arabic («المبلغ، الحساب»), the unknown ones only counted; null when there is none. */
export function changedColumnNames(item: TransactionHistoryItem): string | null {
  const columns = changedColumns(item);
  const named = [...new Set(columns.map((c) => AUDIT_COLUMN[c]).filter((c): c is string => !!c))];
  const others = columns.filter((c) => !AUDIT_COLUMN[c]).length;
  return (others ? [...named, `${others} حقل آخر`] : named).join('، ') || null;
}

/** `{ fundId }` for a lookup's query, or no parameter at all. */
export function fundParam(fundId: string | null | undefined): Record<string, string> {
  return fundId ? { fundId } : {};
}
