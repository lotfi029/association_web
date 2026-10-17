import { HttpErrorResponse } from '@angular/common/http';
import type { ErrorDisplayService } from '@core/errors/error-display.service';
import { ATTACHMENT_MAX_MB } from '@data/beneficiaries/models/beneficiary.model';

/**
 * BS-W3: the attachment way-out texts. The API's codes carry their Arabic `detail` (`Beneficiary.AttachmentTooLarge` 413,
 * `…TypeNotAllowed` / `…ContentMismatch` / `…FileRequired` 400, `…AttachmentLimit` 409, `…NotFound` / `…FileMissing` 404),
 * shown as is through `ErrorDisplayService`. Two cases have no such body: a 413 from a proxy in front of the API (no
 * ProblemDetails), and the title's validation error (a field error on `Title`, its message already Arabic).
 */
export function attachmentErrorText(error: unknown, display: ErrorDisplayService): string {
  if (!(error instanceof HttpErrorResponse)) return 'حدث خطأ.';
  const titleError = display.fieldError(error, 'Title');
  if (titleError) return titleError;
  if (error.status === 413 && !display.problemOf(error)) return `حجم الملف أكبر من ${ATTACHMENT_MAX_MB} ميجابايت.`;
  if (error.status === 404 && !display.problemOf(error)) return 'المرفق أو المستفيد غير موجود.';
  return display.messageFor(error);
}
