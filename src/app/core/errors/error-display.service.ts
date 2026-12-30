import { Injectable, inject } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { I18nService } from '@core/i18n/i18n.service';
import { ToastBus } from '@util/toast-bus';
import { ApiProblemDetails, isApiProblemDetails } from './api-error';

/** M0.1-8: the modules whose codes are still expected to have (or gain) `ar.json` entries — HR and
 * Identity's own catalogs are hand-maintained here (R2's decision), so a miss among them is a real
 * gap worth a console warning. Inventory/Suppliers/Beneficiaries/Kitchen codes are deliberately
 * routed straight to the server's own (already-Arabic) `detail` by design (plan §3.4) — an API resx
 * gap there (tracked separately, see the "B1.1-3 resx list" in PROGRESS.md) is not this client's
 * bug to warn about on every single request. */
const WARN_ON_MISSING_PREFIXES = ['Hr.', 'Identity.', 'Auth.', 'Leave.', 'Role.'];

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
    // Unknown code — decision 2's documented fallback: detail (usually English). Warn only for the
    // HR/Identity/Auth/Leave/Role families (M0.1-8) — those are hand-maintained in `ar.json`, so a
    // miss is this client's own gap. A module (Inventory/Suppliers/Beneficiaries/Kitchen) code
    // missing its resx entry is the API's gap, not this client's, and is expected until B1.1-3 lands.
    if (WARN_ON_MISSING_PREFIXES.some((prefix) => problem.title.startsWith(prefix))) {
      console.warn(`[i18n] no Arabic entry for error code "${problem.title}"`, problem);
    }
    return problem.detail ?? this.i18n.t('common.unexpectedError');
  }

  /** The server's own sentences for a refused save: a validation failure's (its `title` only says that there are some), else
   * `messageFor`. */
  refusalFor(error: HttpErrorResponse): string {
    const said = Object.values(this.problemOf(error)?.errors ?? {}).flat();
    return said.length ? [...new Set(said)].join(' ') : this.messageFor(error);
  }

  /** Shows the translated message as a toast — the common case for a write that just failed. */
  toastFor(error: HttpErrorResponse, params?: Record<string, string | number>): void {
    this.toast.show(this.messageFor(error, params), 'danger');
  }

  /** The same for any failure of an async step: `otherwise` where no answer of the API is behind it (a chunk that did not load). */
  toastFailure(error: unknown, otherwise: string): void {
    this.toast.show(error instanceof HttpErrorResponse ? this.messageFor(error) : otherwise, 'danger');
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
