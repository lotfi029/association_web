import { Injectable, inject } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { I18nService } from '@core/i18n/i18n.service';
import { ToastBus } from '@util/toast-bus';
import { ApiProblemDetails, isApiProblemDetails } from './api-error';

/**
 * Renders `detail`, never re-translates — except for the codes the API itself never gets to
 * translate (decision 2 / R2). `title` is switched on only where a real affordance is needed
 * (e.g. `Leave.AnnualBalanceExceeded`'s "submit as unpaid instead"), not for wording.
 */
@Injectable({ providedIn: 'root' })
export class ErrorDisplayService {
  private readonly i18n = inject(I18nService);
  private readonly toast = inject(ToastBus);

  /** The Arabic (or English-fallback) message for a failed HttpErrorResponse's ProblemDetails
   * body. `params` fills the three parameterised Leave.* templates (R2) — pass what the caller
   * already knows (its own form values, the policy/balance it already fetched). */
  messageFor(error: HttpErrorResponse, params?: Record<string, string | number>): string {
    const problem = this.problemOf(error);
    if (!problem) {
      return this.i18n.t('common.unexpectedError');
    }
    const translated = this.i18n.error(problem.title, params);
    if (translated !== null) {
      return translated;
    }
    // Unknown code — decision 2's documented fallback: detail (usually English), and warn so the
    // gap between ar.json and the server's actual codes stays discoverable, not silent.
    console.warn(`[i18n] no Arabic entry for error code "${problem.title}"`, problem);
    return problem.detail ?? this.i18n.t('common.unexpectedError');
  }

  /** Shows the translated message as a toast — the common case for a write that just failed. */
  toastFor(error: HttpErrorResponse, params?: Record<string, string | number>): void {
    this.toast.show(this.messageFor(error, params), 'danger');
  }

  problemOf(error: HttpErrorResponse): ApiProblemDetails | null {
    return isApiProblemDetails(error.error) ? error.error : null;
  }

  /** Maps `extensions.errors`' PascalCase-keyed validation failures for display against a
   * specific field — the caller supplies the C# property path (`"FirstNameAr"`, or
   * `"Settings.MaxHoursPerRequest"` for the flat leave-policy body). */
  fieldError(error: HttpErrorResponse, propertyPath: string): string | null {
    const problem = this.problemOf(error);
    const messages = problem?.errors?.[propertyPath];
    return messages && messages.length > 0 ? messages[0] : null;
  }
}
