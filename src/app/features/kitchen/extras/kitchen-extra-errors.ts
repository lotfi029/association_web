import { HttpErrorResponse } from '@angular/common/http';
import { errorCode, isApiProblemDetails } from '@core/errors/api-error';
import type { ErrorDisplayService } from '@core/errors/error-display.service';

/**
 * KXW-0 (FR-017): the extras error codes, beside their screens. The words are the API's resx (`ErrorMessages.resx` at
 * `f646be4`), used when a response has no `detail`; normally the server's own Arabic `detail` is shown as it is.
 *
 * The API formats `Error.Args` into `detail` and does not send them as a field (`ResultHttpExtensions.ToProblem`), so
 * the reduce range and the KXR numbers are read back from `detail`: the arguments are invariant numbers (`0.###`) and
 * `KXR_` numbers, never localized, so the parse is exact.
 */
export const KITCHEN_EXTRA_ERRORS: Readonly<Record<string, string>> = {
  'Extra.ReasonRequired': 'اختر سبب المادة الإضافية.',
  'Extra.ReasonTextRequired': 'اكتب شرحًا للمادة الإضافية (من 3 إلى 500 حرف).',
  'Extra.NotFound': 'طلب المادة الإضافية غير موجود.',
  'Extra.OrderNotOpen': 'لا تُضاف المواد الإضافية إلا على أمر إنتاج مفتوح.',
  'Extra.ProductInactive': 'هذه المادة غير مفعّلة ولا يمكن طلبها.',
  'Extra.NotOpen': 'هذه المادة الإضافية مرفوضة أو ملغاة.',
  'Extra.RejectNoteRequired': 'اكتب سبب رفض المادة الإضافية.',
  'Extra.MealNotInProduction': 'هذه الوجبة ليست ضمن الإنتاج الحالي.',
  'Extra.SelfApproval': 'لا يمكن لطالب المادة الإضافية اعتمادها بنفسه.',
  'Extra.NotPending': 'هذه المادة الإضافية ليست بانتظار الاعتماد.',
  'Extra.NotApproved': 'هذا الإجراء يحتاج مادة إضافية معتمدة.',
  'Extra.AlreadyInUse': 'صُرف أو استُلم أو استُهلك جزء من هذه المادة الإضافية؛ لا يمكن إلغاؤها.',
  'Extra.ReduceInvalid': 'يجب أن تكون الكمية الجديدة بين {0} و{1}.',
  'Extra.FractionNotAllowed': 'وحدة هذه المادة لا تقبل الكسور.',
  'Extra.PendingOnPlan': 'في الخطة مواد إضافية ما زالت بانتظار الاعتماد.',
  'Production.ExtrasPending': 'في أمر الإنتاج مواد إضافية ما زالت بانتظار الاعتماد: {0}.',
  'Production.ExtrasOutstanding': 'في أمر الإنتاج مواد إضافية معتمدة لم تصل إلى المطبخ بعد: {0}.',
  'Production.InsufficientStock': 'الرصيد غير كافٍ للأصناف: {0}.',
};

export interface ReduceRange {
  readonly minimum: number;
  readonly maximum: number;
}

/** The reduce dialog's range text: «بين 2 و 4». */
export function reduceRangeText(range: ReduceRange): string {
  return `بين ${range.minimum} و ${range.maximum}`;
}

/** `409 Extra.ReduceInvalid`: the minimum and maximum (its two Args, read from `detail`), or null for any other error. */
export function reduceRange(error: unknown): ReduceRange | null {
  if (errorCode(error) !== 'Extra.ReduceInvalid') return null;
  const numbers = (detailOf(error) ?? '').match(/-?\d+(?:\.\d+)?/g);
  if (!numbers || numbers.length < 2) return null;
  return { minimum: Number(numbers[0]), maximum: Number(numbers[1]) };
}

/** `Production.ExtrasPending` / `ExtrasOutstanding`: the `KXR_` numbers the error names, for links to the extra. */
export function extraNumbers(error: unknown): readonly string[] {
  const code = errorCode(error);
  if (code !== 'Production.ExtrasPending' && code !== 'Production.ExtrasOutstanding' && code !== 'Production.InsufficientStock') return [];
  return [...new Set((detailOf(error) ?? '').match(/KXR_\d+/g) ?? [])];
}

/** A failed extras call's Arabic message: the reduce range in the dialog's own words, else the server's `detail`, else
 * the resx text above, else the generic display. */
export function kitchenExtraErrorMessage(error: unknown, errorDisplay: ErrorDisplayService): string {
  const range = reduceRange(error);
  if (range) return `يجب أن تكون الكمية الجديدة ${reduceRangeText(range)}.`;
  const detail = detailOf(error);
  if (detail) return detail;
  const code = errorCode(error);
  const text = code ? KITCHEN_EXTRA_ERRORS[code] : undefined;
  if (text && !text.includes('{')) return text;
  return error instanceof HttpErrorResponse ? errorDisplay.messageFor(error) : 'حدث خطأ غير متوقع.';
}

function detailOf(error: unknown): string | null {
  const body = typeof error === 'object' && error !== null && 'error' in error ? (error as { error: unknown }).error : error;
  return isApiProblemDetails(body) && body.detail ? body.detail : null;
}
