import { HttpErrorResponse } from '@angular/common/http';
import type { ErrorDisplayService } from '@core/errors/error-display.service';
import { financeErrorMessage, problemCode } from '../../shared/finance-errors';

/**
 * R2W2–R2W5: the loan codes with a way out (plan §2.1–2.3) — the text names what to do next; anything else shows the
 * server's Arabic `detail` (`financeErrorMessage`, 404 = «غير موجود أو خارج صناديقك»).
 */
export const LOAN_WAY_OUT: Readonly<Record<string, string>> = {
  'Loan.ProductLocked': 'النوع مستخدم في قروض — انسخه نوعًا جديدًا.',
  'Loan.NameTaken': 'الاسم مستخدم بالفعل — اختر اسمًا آخر.',
  'Loan.VillageNotInCenter': 'القرية لا تتبع المركز المختار — اختر قرية من قرى المركز.',
  'Loan.ProductInactive': 'نوع التمويل موقوف — اختر نوعًا نشطًا.',
  'Loan.FundMissing': 'صندوق القرض الحسن غير موجود أو غير نشط — اطلب من المدير المالي تفعيله.',
  'Loan.AccountNotInLoanFund': 'الحساب ليس من حسابات صندوق القرض الحسن — اختر حسابًا من القائمة.',
  'Loan.NeedsManagerApproval': 'للمستفيد قرض آخر قائم — يلزم موافقة المدير قبل الصرف.',
  'Loan.SelfApproval': 'لا يوافق على القرض من سجّله — يوافق مدير آخر.',
  'Loan.WriteOffStale': 'الرصيد تغيّر — يجب إعادة الطلب.',
  'Loan.WriteOffDraftWaiting': 'على القرض إعفاء قديم ما زال مسودة — رحّله أو ألغِه من «التسويات البسيطة» أولًا.',
  // R2W-FU4 (I-1, R2-FIX-2): existing loans.
  'Loan.OpeningLocked': 'سُجّل عليه تحصيل أو إعفاء — لا يمكن التعديل.',
  'Loan.ReverseWriteOffFirst': 'القرض معفى — اعكس الإعفاء أولًا ثم اعكس التحصيل.',
};

/** A failed loan call's Arabic message; `Finance.InsufficientBalance` gets the account balance when the caller knows it. */
export function loanErrorMessage(error: unknown, errorDisplay: ErrorDisplayService, context: { readonly balance?: string | null } = {}): string {
  const code = problemCode(error);
  if (code === 'Finance.InsufficientBalance') {
    const base = financeErrorMessage(error, errorDisplay);
    return context.balance ? `${base} رصيد الحساب الآن: ${context.balance}.` : base;
  }
  const wayOut = code ? LOAN_WAY_OUT[code] : undefined;
  return wayOut ?? financeErrorMessage(error, errorDisplay);
}

/** The call has no answer of the API's own (the line dropped, or a gateway or server failure): it may have acted. */
export const unanswered = (error: unknown): boolean => error instanceof HttpErrorResponse && (error.status === 0 || error.status >= 500);

/** `409 Loan.NationalIdTaken` names the existing borrower in `extensions.borrowerId`. */
export function takenBorrowerId(error: unknown): string | null {
  if (problemCode(error) !== 'Loan.NationalIdTaken') return null;
  const body = (error as HttpErrorResponse).error as Record<string, unknown> | null;
  const fromExt = (body?.['extensions'] as Record<string, unknown> | undefined)?.['borrowerId'];
  const id = fromExt ?? body?.['borrowerId'];
  return typeof id === 'string' ? id : null;
}
