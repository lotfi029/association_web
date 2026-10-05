import type { HttpErrorResponse } from '@angular/common/http';
import type { ErrorDisplayService } from '@core/errors/error-display.service';
import { financeErrorMessage, problemCode } from '../shared/finance-errors';

/** R2W8: the payroll codes with a way out (plan §2.7); anything else shows the server's Arabic `detail`. */
export const PAYROLL_WAY_OUT: Readonly<Record<string, string>> = {
  'Payroll.AccountFundMismatch': 'اختر حسابًا نشطًا واحدًا من كل صندوق يدفع رواتب — الصناديق المظللة تحتاج حسابًا.',
  'Payroll.MonthAlreadyPosted': 'لهذا الشهر مسير بالفعل — افتحه، أو اعكسه أولًا لإعادة الترحيل.',
  'Payroll.NothingToPost': 'لا صافي رواتب للترحيل — أدخل المبالغ واحفظ المسير، أو اختر «لا رواتب هذا الشهر».',
  'Payroll.NotDraft': 'المسير لم يعد مسودة — حدّث الصفحة.',
  'Payroll.HasApprovedPayments': 'اعكس مصروف الصافي المعتمد أولًا، ثم اعكس الترحيل.',
  'Payroll.LineNotFound': 'قسم في القائمة لم يعد على المسير — حدّث الصفحة.',
  'Entry.HasSettlements': 'سُدد جزء من مستحقات المسير — اعكس السداد أولًا.',
};

/** The problem body's extension (`ToProblem` merges `Error.Extensions` at the top level; older shapes nest it). */
export function problemExtension<T>(error: unknown, key: string): T | null {
  const body = (error as HttpErrorResponse | null)?.error as Record<string, unknown> | null | undefined;
  if (!body || typeof body !== 'object') return null;
  const value = body[key] ?? (body['extensions'] as Record<string, unknown> | undefined)?.[key];
  return (value as T | undefined) ?? null;
}

export function payrollErrorMessage(error: unknown, errorDisplay: ErrorDisplayService): string {
  const code = problemCode(error);
  if (code === 'Finance.PeriodReconciled' || code === 'Finance.InsufficientBalance') {
    const fund = problemExtension<string>(error, 'fundNameAr');
    const base = code === 'Finance.PeriodReconciled' ? 'الفترة مسوّاة في صندوق' : 'رصيد الحساب المختار لا يكفي في صندوق';
    return fund ? `${base} «${fund}» — ${code === 'Finance.PeriodReconciled' ? 'لا يُرحَّل بتاريخ اليوم قبل آخر تسوية معتمدة.' : 'غذِّ الحساب أو اختر حسابًا آخر (الرصيد ناقص المصروفات المعلقة).'}` : financeErrorMessage(error, errorDisplay);
  }
  return (code ? PAYROLL_WAY_OUT[code] : undefined) ?? financeErrorMessage(error, errorDisplay);
}

export const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

/** The sheet's net = gross − insurance − tax − other (the employer's share is on top, not deducted). */
export function lineNet(gross: number, insurance: number, tax: number, other: number): number {
  return Math.round((gross - insurance - tax - other) * 100) / 100;
}
