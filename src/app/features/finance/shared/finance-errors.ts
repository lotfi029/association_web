import { HttpErrorResponse } from '@angular/common/http';
import type { ErrorDisplayService } from '@core/errors/error-display.service';

/** W8: fund scope is 404, never 403 (`Finance.*NotFound`) — an id outside the caller's funds reads as this, never a raw error. */
export const NOT_IN_SCOPE = 'غير موجود أو خارج صناديقك';

/** BS-W4 (BS-A4): a beneficiary link (payee, sponsored beneficiary, borrower) refused because the beneficiary was
 * deactivated or deleted meanwhile — not a fund-scope 404, so it never reads «خارج صناديقك». */
const BENEFICIARY_LINK_MESSAGES: Readonly<Record<string, string>> = {
  'Finance.BeneficiaryInactive': 'المستفيد غير نشط — فعّله من «المستفيدون» أو اختر مستفيدًا أخرى.',
  'Finance.BeneficiaryNotFound': 'المستفيد لم يعد موجودًا (ربما حُذف) — اختر مستفيدًا أخرى.',
};

/** The Arabic message of a failed finance call: «غير موجود أو خارج صناديقك» for a 404, else the server's Arabic `detail`. */
export function financeErrorMessage(error: unknown, errorDisplay: ErrorDisplayService): string {
  if (error instanceof HttpErrorResponse) {
    const code = problemCode(error);
    if (code && BENEFICIARY_LINK_MESSAGES[code]) return BENEFICIARY_LINK_MESSAGES[code];
    return error.status === 404 ? NOT_IN_SCOPE : errorDisplay.messageFor(error);
  }
  return 'حدث خطأ.';
}

/** The status pill of an active/inactive row. */
export function activePill(isActive: boolean): { readonly variant: 'success' | 'archived'; readonly label: string } {
  return isActive ? { variant: 'success', label: 'نشط' } : { variant: 'archived', label: 'معطّل' };
}

/** A money input: a non-negative number with at most 2 decimals (CR-WEB: moved to `util/money` so kitchen uses it too). */
export { isMoney } from '@util/money';

/** A resource's value, or `undefined` while it has none — `value()` throws once the resource is in its error state (a
 * 404 on an id outside the caller's funds), so every read outside the template's error branch goes through this. */
export function safeValue<T>(resource: { hasValue(): boolean; value(): T }): T | undefined {
  return resource.hasValue() ? resource.value() : undefined;
}

// ─── W9: transaction codes with a way out ──────────────────────────────────────────────────────────────────
/** The ProblemDetails `title` (the stable `Error.Code`) of a failed call, or `null`. */
export function problemCode(error: unknown): string | null {
  if (!(error instanceof HttpErrorResponse)) return null;
  const body: unknown = error.error;
  if (body && typeof body === 'object' && 'title' in body && typeof (body as { title: unknown }).title === 'string') {
    return (body as { title: string }).title;
  }
  return null;
}

/**
 * W9 (docs/WEB-CHAIN-PLAN.md W9 «Codes with a way out»): the Arabic message the transaction screens show for these codes
 * instead of the bare `detail` — each one names what to do next. `Finance.InsufficientBalance` gets the account balance
 * appended by the caller (`transactionErrorMessage`'s `balance`).
 */
export const TRANSACTION_WAY_OUT: Readonly<Record<string, string>> = {
  'Finance.InsufficientBalance': 'رصيد الحساب لا يكفي لهذه الحركة — غذِّ الحساب بتحويل أو إيراد معتمد ثم أعد المحاولة، أو اختر حسابًا آخر في المسودة.',
  'Finance.PeriodReconciled': 'الفترة مسوّاة — استخدم عكس الحركة، ثم سجّل القيد الصحيح بتاريخ بعد آخر تسوية معتمدة.',
  'Finance.SelfApproval': 'لا يعتمد المستند من أنشأه — يعتمده مسؤول اعتماد آخر من «الاعتمادات».',
  'Finance.AlreadyReversed': 'هذا المستند معكوس بالفعل أو عليه مستند عكس قيد الاعتماد — افتح مستند العكس من الرابط في التفاصيل.',
  'Finance.AccountRequired': 'اختر الحساب في المسودة ثم احفظها قبل الإرسال للاعتماد.',
  'Finance.AmountRequired': 'أدخل مبلغ المسودة (أكبر من صفر) ثم احفظها قبل الإرسال للاعتماد.',
  'Finance.CategoryRequired': 'اختر البند في المسودة ثم احفظها قبل الإرسال للاعتماد.',
  'Finance.KitchenOnlyOnKitchenFund': 'المطبخ والموسم لحركات صندوق المطبخ فقط — أزل المطبخ والموسم أو اختر حسابًا من صندوق المطبخ.',
  // R2W6: a settling income / expense (`settlesEntryId`).
  'Entry.OverSettled':
    'المبلغ أكبر من المتبقي على المستحق (بعد السدادات التي تنتظر الاعتماد) — أدخل مبلغًا أقل.',
  'Entry.SettlementInvalid':
    'لا يمكن ربط هذا المستند بالمستحق — يجب أن يكون المستحق معتمدًا، والحساب من صندوقه.',
  'Finance.SeasonNotOfKitchen':
    'الموسم المختار لا يتبع هذا المطبخ — اختر موسمًا من مواسم المطبخ نفسه أو أزل الموسم.',
  // R2W-FU4 (R2-FIX-2 F-3): reversing a collection of a written-off loan.
  'Loan.ReverseWriteOffFirst': 'القرض معفى — اعكس الإعفاء أولًا ثم اعكس التحصيل.',
  // R2W-FU4 (R2-FIX-1 I-4): reversing a payout while a collection waits.
  'Loan.HasPendingCollections':
    'على القرض تحصيلات تنتظر الاعتماد — اعتمدها أو ارفضها أولًا ثم اعكس الصرف.',
};

/** The codes that send the user back to the Draft's edit form (the way out is fixing a field). */
export const TRANSACTION_EDIT_CODES: ReadonlySet<string> = new Set([
  'Finance.AccountRequired',
  'Finance.AmountRequired',
  'Finance.CategoryRequired',
  'Finance.KitchenOnlyOnKitchenFund',
  'Finance.SeasonNotOfKitchen',
]);

/** A failed transaction call's Arabic message: the way-out text for the codes above (with the account `balance` for
 * `Finance.InsufficientBalance` when the caller knows it), else `financeErrorMessage`. */
export function transactionErrorMessage(
  error: unknown,
  errorDisplay: ErrorDisplayService,
  context: { readonly balance?: string | null } = {},
): { readonly code: string | null; readonly message: string } {
  const code = problemCode(error);
  const wayOut = code ? TRANSACTION_WAY_OUT[code] : undefined;
  if (!wayOut) return { code, message: financeErrorMessage(error, errorDisplay) };
  if (code === 'Finance.InsufficientBalance' && context.balance) return { code, message: `${wayOut} رصيد الحساب الآن: ${context.balance}.` };
  return { code, message: wayOut };
}
