import { HttpErrorResponse } from '@angular/common/http';
import type { ErrorDisplayService } from '@core/errors/error-display.service';

/** W8: fund scope is 404, never 403 (`Finance.*NotFound`) — an id outside the caller's funds reads as this, never a raw error. */
export const NOT_IN_SCOPE = 'غير موجود أو خارج صناديقك';

/** The Arabic message of a failed finance call: «غير موجود أو خارج صناديقك» for a 404, else the server's Arabic `detail`. */
export function financeErrorMessage(error: unknown, errorDisplay: ErrorDisplayService): string {
  if (error instanceof HttpErrorResponse) {
    return error.status === 404 ? NOT_IN_SCOPE : errorDisplay.messageFor(error);
  }
  return 'حدث خطأ.';
}

/** The status pill of an active/inactive row. */
export function activePill(isActive: boolean): { readonly variant: 'success' | 'archived'; readonly label: string } {
  return isActive ? { variant: 'success', label: 'نشط' } : { variant: 'archived', label: 'معطّل' };
}

/** A money input: a non-negative number with at most 2 decimals. */
export function isMoney(value: number | null | undefined, allowZero = true): value is number {
  if (value === null || value === undefined || Number.isNaN(value)) return false;
  if (value < 0 || (!allowZero && value === 0)) return false;
  return Math.abs(Math.round(value * 100) - value * 100) < 1e-6;
}

/** A resource's value, or `undefined` while it has none — `value()` throws once the resource is in its error state (a
 * 404 on an id outside the caller's funds), so every read outside the template's error branch goes through this. */
export function safeValue<T>(resource: { hasValue(): boolean; value(): T }): T | undefined {
  return resource.hasValue() ? resource.value() : undefined;
}
