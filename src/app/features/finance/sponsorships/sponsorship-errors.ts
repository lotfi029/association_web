import { HttpErrorResponse } from '@angular/common/http';
import type { ErrorDisplayService } from '@core/errors/error-display.service';
import { financeErrorMessage } from '../shared/finance-errors';

/**
 * W10: the sponsorship codes a screen offers a way out of (docs/WEB-CHAIN-PLAN.md W10 «Codes»), with the Arabic text that
 * names that way out. Every other code falls back to W8's `financeErrorMessage` (the server's Arabic `detail`; 404 =
 * «غير موجود أو خارج صناديقك»). Kept here, not in `shared/finance-errors.ts` (W9 owns that file).
 */
const SPONSORSHIP_MESSAGES: Readonly<Record<string, string>> = {
  'Sponsorship.Overpaid':
    'المبلغ أكبر من المتبقي على الكفالة (بعد خصم الرصيد الدائن والدفعات التي تنتظر الاعتماد)، وسياسة هذا الكافل رفض الزيادة. سجّل مبلغًا لا يتجاوز المتبقي، أو غيّر سياسة الكافل إلى «رصيد دائن».',
  'Sponsorship.HasCredit': 'على الكفالة رصيد دائن لم يُستخدم. لإنهائها اختر «التنازل عن المتبقي» ثم أعد المحاولة.',
  'Sponsorship.HasUnpaid': 'على الكفالة أقساط غير مدفوعة. لإنهائها اختر «التنازل عن المتبقي» ثم أعد المحاولة.',
  'Sponsorship.HasPendingPayments': 'على الكفالة دفعة تنتظر الاعتماد. اعتمدها أو ألغها من شاشة الاعتمادات أولًا، ثم أعد المحاولة.',
  'Sponsorship.InvalidTransition': 'حالة الكفالة لا تسمح بهذا الإجراء الآن — ربما غيّرها مستخدم آخر. حدّث الصفحة لترى حالتها الحالية.',
  'Sponsorship.AccountFundMismatch': 'حساب الدفعة يجب أن يتبع صندوق الكفالة نفسه.',
  'Sponsorship.SponsorNotDonor': 'الكافل يجب أن يكون متبرعًا، لا موردًا.',
};

/** The code (ProblemDetails `title`) of a failed call, or null. */
export function errorCode(error: unknown): string | null {
  if (!(error instanceof HttpErrorResponse)) return null;
  const body = error.error as { title?: unknown } | null;
  return body && typeof body.title === 'string' ? body.title : null;
}

/** The Arabic message of a failed sponsorship call. */
export function sponsorshipErrorMessage(error: unknown, errorDisplay: ErrorDisplayService): string {
  const code = errorCode(error);
  if (code && SPONSORSHIP_MESSAGES[code]) return SPONSORSHIP_MESSAGES[code];
  return financeErrorMessage(error, errorDisplay);
}
