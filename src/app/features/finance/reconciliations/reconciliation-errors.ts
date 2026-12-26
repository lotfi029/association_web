import { errorCode } from '@core/errors/api-error';
import type { ErrorDisplayService } from '@core/errors/error-display.service';
import { financeErrorMessage } from '../shared/finance-errors';

/**
 * W11: the reconciliation codes this screen offers a way out of (plan rule 4 — branch on the code only there). Every
 * other failure shows the server's Arabic `detail` (`financeErrorMessage`, 404 → «غير موجود أو خارج صناديقك»).
 */
export const RECONCILIATION_CODES = {
  /** 409 on approve: the account moved since submit → the banner with «إعادة إلى المسودة». */
  SnapshotChanged: 'Reconciliation.SnapshotChanged',
  /** 409 on create: the account already has a Draft or PendingApproval one → «فتح الجرد المفتوح» / «فتح المطابقة المفتوحة». */
  OpenExists: 'Reconciliation.OpenExists',
  /** 400 on submit: a non-zero difference without a reason → the reason field is focused and marked. */
  ReasonRequired: 'Reconciliation.ReasonRequired',
  /** 409 on approve: a negative adjustment larger than the account's balance. */
  InsufficientBalance: 'Finance.InsufficientBalance',
} as const;

export type ReconciliationCode = (typeof RECONCILIATION_CODES)[keyof typeof RECONCILIATION_CODES];

/** Fallback Arabic text for the handled codes, used only when the server sent no `detail`. */
const FALLBACK: Readonly<Record<ReconciliationCode, string>> = {
  'Reconciliation.SnapshotChanged': 'تغيّرت حركات الحساب منذ الإرسال. أعد الجرد أو المطابقة إلى المسودة ثم أرسل من جديد.',
  'Reconciliation.OpenExists': 'يوجد جرد أو مطابقة لم تكتمل لهذا الحساب.',
  'Reconciliation.ReasonRequired': 'الفرق غير صفر: اكتب سبب الفرق.',
  'Finance.InsufficientBalance': 'رصيد الحساب لا يكفي لترحيل تسوية فرق (عجز).',
};

/** The handled code of `error`, or null. */
export function reconciliationCode(error: unknown): ReconciliationCode | null {
  const code = errorCode(error);
  return code && (Object.values(RECONCILIATION_CODES) as string[]).includes(code) ? (code as ReconciliationCode) : null;
}

/** The Arabic message of a failed reconciliation call: the server's `detail`, else the fallback of a handled code. */
export function reconciliationErrorMessage(error: unknown, errorDisplay: ErrorDisplayService): string {
  const message = financeErrorMessage(error, errorDisplay);
  const code = reconciliationCode(error);
  return code && (!message || message === 'حدث خطأ.') ? FALLBACK[code] : message;
}
