import { HttpErrorResponse } from '@angular/common/http';
import type { ErrorDisplayService } from '@core/errors/error-display.service';
import { ATTACHMENT_MAX_MB, type BeneficiaryUsage } from '@data/beneficiaries/models/beneficiary.model';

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

/** BS-W4: the `usages` of a 409 `Beneficiary.InUse` (the API merges `Error.Extensions` into the ProblemDetails), or `[]`
 * for any other failure. Rows with a non-positive count are dropped (the API sends the used ones only). */
export function beneficiaryUsages(error: unknown): readonly BeneficiaryUsage[] {
  if (!(error instanceof HttpErrorResponse)) return [];
  const body = error.error as { title?: unknown; usages?: unknown } | null;
  if (!body || body.title !== 'Beneficiary.InUse' || !Array.isArray(body.usages)) return [];
  return body.usages
    .filter((u): u is BeneficiaryUsage => !!u && typeof u === 'object' && typeof (u as BeneficiaryUsage).kindAr === 'string')
    .map((u) => ({ moduleAr: String(u.moduleAr ?? ''), kindAr: u.kindAr, count: Number(u.count) || 0, cancelled: Number(u.cancelled) || 0 }))
    .filter((u) => u.count > 0);
}

/** «كفالات: 2 (منها 1 ملغاة)» — the API's own wording of one usage row. */
export function usageText(u: BeneficiaryUsage): string {
  return u.cancelled > 0 ? `${u.kindAr}: ${u.count} (منها ${u.cancelled} ملغاة)` : `${u.kindAr}: ${u.count}`;
}
