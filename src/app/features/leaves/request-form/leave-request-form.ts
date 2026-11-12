import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { inclusiveDayCount, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { HrPermissions, SettingsPermissions } from '@core/permissions/permissions';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsField } from '@ui/field/field';
import {
  EmployeeLeaveSummaryDetail,
  LEAVE_KIND_LABELS_AR,
  LeaveKind,
  LeavePolicySettings,
  RequestLeaveBody,
} from '../models/leave.model';
import { LeaveApiService } from '../services/leave-api.service';
import { safeHttpResource } from '@util/safe-resource';

/**
 * G7's one form, `Kind` switches the shape — enforced client-side so the user does not learn the
 * rule from a 400 (`Leave.HourlySameDayRequired`/`HourlyTimesRequired`/`HourlyTimesNotAllowed`/
 * `RangeInvalid`):
 * - `HourlyPermission`: `startDate === endDate`, both times required, `endTime > startTime`.
 * - `AnnualVacation`/`UnpaidVacation`: a date range, times must be empty, `endDate >= startDate`.
 *
 * Self-service (`POST /requests`) vs. the HR/manager variant (`POST /requests/for-employee`) is
 * picked by whether `targetEmployeeId` was supplied — self-service defaults to the signed-in
 * employee's own id and hides the field entirely, since `Leave.RequestOwnOnly` would reject
 * anything else anyway.
 */
@Component({
  selector: 'app-leave-request-form',
  imports: [AmsButton, AmsField],
  templateUrl: './leave-request-form.html',
  styleUrl: './leave-request-form.scss',
})
export class LeaveRequestForm {
  private readonly api = inject(LeaveApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly HrPermissions = HrPermissions;
  protected readonly kindLabels = LEAVE_KIND_LABELS_AR;

  /** When set, this is HR/manager creating a request for someone else; when null, it's the
   * signed-in employee's own self-service request. */
  readonly targetEmployeeId = input<string | null>(null);
  /** FW: hosted in the request window - the window owns the buttons (it calls \`submit()\`). */
  readonly embedded = input(false);
  /** FW: the window's quick view - the reason (optional) comes with «المزيد من التفاصيل». */
  readonly compact = input(false);
  readonly submitted = output<void>();
  readonly cancelled = output<void>();

  /** The employee this submission is actually for — self-service falls back to the signed-in
   * user's own id, matching `submit()`'s own resolution below. Exposed as a `computed` so the
   * summary resource (W1) can key on the same value without duplicating the fallback logic. */
  protected readonly effectiveEmployeeId = computed(
    () => this.targetEmployeeId() ?? this.permissions.employeeId(),
  );

  protected readonly kind = signal<LeaveKind>('AnnualVacation');
  protected readonly startDate = signal(todayCairo());
  protected readonly endDate = signal(todayCairo());
  protected readonly startTime = signal('09:00');
  protected readonly endTime = signal('17:00');
  protected readonly reason = signal('');
  readonly submitting = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly formErrorCode = signal<string | null>(null);

  /** Best-effort only — an ordinary Employee submitting their own request usually lacks
   * `Settings.View` (decision 1's HR/Settings.View gap), so this may simply 403 in the
   * background. Used only to fill R2's `{max}` placeholder when available; the three
   * parameterised error codes still render (from `hours`/`days` the form always knows about its
   * own submission) when this hasn't loaded. */
  protected readonly policy = safeHttpResource<LeavePolicySettings>(() =>
    // WEBF-6: only with the read's own gate — no background 403 for an ordinary employee.
    this.permissions.has(SettingsPermissions.View) ? '/api/leaves/policy' : undefined,
  );

  /** W1 — real `{used}`/`{remaining}` numbers for the monthly-cap and annual-balance templates.
   * Also best-effort: `HR.Leaves.View` is gated the same way `Settings.View` gates `policy` above
   * (R1) — a plain Employee submitting their own request lacks it, so this 403s in the background
   * too, and both templates fall back to an em-dash for that user. Recorded as a known, owner-
   * flagged limit (PROGRESS.md), not fixed by this form. */
  protected readonly summary = safeHttpResource<EmployeeLeaveSummaryDetail>(() => {
    const id = this.effectiveEmployeeId();
    return id && this.permissions.has(HrPermissions.Leaves.View) ? `/api/leaves/summary/${id}` : undefined;
  });

  protected readonly isHourly = computed(() => this.kind() === 'HourlyPermission');

  protected readonly dayCount = computed(() => {
    if (this.isHourly()) return 0;
    if (!this.startDate() || !this.endDate() || this.endDate() < this.startDate()) return 0;
    return inclusiveDayCount(this.startDate(), this.endDate());
  });

  protected onKindChange(kind: LeaveKind): void {
    this.kind.set(kind);
    if (kind === 'HourlyPermission') {
      this.endDate.set(this.startDate());
    }
  }

  protected onStartDateChange(value: string): void {
    this.startDate.set(value);
    if (this.isHourly()) {
      this.endDate.set(value);
    }
  }

  private validate(): string | null {
    if (this.isHourly()) {
      if (this.startDate() !== this.endDate()) {
        return 'يجب أن يبدأ الإذن بالساعات وينتهي في نفس اليوم.';
      }
      if (!this.startTime() || !this.endTime()) {
        return 'وقت البداية والنهاية مطلوبان للإذن بالساعات.';
      }
      if (this.endTime() <= this.startTime()) {
        return 'يجب أن يكون وقت النهاية بعد وقت البداية.';
      }
    } else {
      if (this.endDate() < this.startDate()) {
        return 'تاريخ النهاية يجب ألا يكون قبل تاريخ البداية.';
      }
    }
    return null;
  }

  async submit(): Promise<void> {
    const employeeId = this.effectiveEmployeeId();
    if (!employeeId) return;

    const clientError = this.validate();
    if (clientError) {
      this.formError.set(clientError);
      return;
    }

    const body: RequestLeaveBody = {
      employeeId,
      kind: this.kind(),
      startDate: this.startDate(),
      endDate: this.isHourly() ? this.startDate() : this.endDate(),
      startTime: this.isHourly() ? this.startTime() + ':00' : null,
      endTime: this.isHourly() ? this.endTime() + ':00' : null,
      reason: this.reason() || null,
    };

    this.submitting.set(true);
    this.formError.set(null);
    this.formErrorCode.set(null);
    try {
      const isSelf = this.targetEmployeeId() === null;
      const call = isSelf ? this.api.requestLeave(body) : this.api.createForEmployee(body);
      await firstValueFrom(call);
      this.toast.show('تم إرسال طلب الإجازة.', 'success');
      this.submitted.emit();
    } catch (error: unknown) {
      // Leave.AnnualBalanceExceeded lands here — the affordance the code exists for ("submit as
      // unpaid instead") is the switch-to-UnpaidVacation button, shown by checking the error
      // *code* (not the translated message text) so it survives ar.json wording changes.
      if (error instanceof HttpErrorResponse) {
        const code = this.errorDisplay.problemOf(error)?.title ?? null;
        // WEBF-6: `value()` throws while a resource is in its error state — that used to swallow the server's message.
        const policy = this.policy.hasValue() ? this.policy.value() : undefined;
        const summary = this.summary.hasValue() ? this.summary.value() : undefined;
        const hours = this.isHourly() ? computeHours(this.startTime(), this.endTime()) : 0;

        // W1 fix: params picked by error *code*, never one shared bag reused across every
        // template — the previous shape let the monthly cap silently render the per-request cap
        // (both non-null `??` fallbacks), and `used`/`remaining` were literal em-dashes for every
        // code, always. Each branch below fills only the placeholders its own template uses.
        let params: Record<string, string | number> | undefined;
        if (code === 'Leave.MaxHoursPerRequestExceeded') {
          params = { hours, max: policy?.maxHoursPerRequest ?? '—' };
        } else if (code === 'Leave.MaxHoursPerMonthExceeded') {
          params = {
            hours,
            max: policy?.maxHoursPerMonth ?? '—',
            used: summary?.permissionHoursThisMonth ?? '—',
          };
        } else if (code === 'Leave.AnnualBalanceExceeded') {
          params = { days: this.dayCount(), remaining: summary?.annualRemaining ?? '—' };
        }

        this.formError.set(this.errorDisplay.messageFor(error, params));
        this.formErrorCode.set(code);
      } else {
        this.formError.set('حدث خطأ غير متوقع.');
      }
    } finally {
      this.submitting.set(false);
    }
  }

  protected switchToUnpaid(): void {
    this.kind.set('UnpaidVacation');
    this.formError.set(null);
    this.formErrorCode.set(null);
  }

  protected readonly showUnpaidSuggestion = computed(() => this.formErrorCode() === 'Leave.AnnualBalanceExceeded');
}

/** `(end - start).TotalHours`, mirroring `LeaveRequest.Create`'s own computation — used only to
 * fill the `{hours}` placeholder in the two hourly-cap error messages (R2). */
function computeHours(startTime: string, endTime: string): number {
  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = endTime.split(':').map(Number);
  return Math.max(0, eh + em / 60 - (sh + sm / 60));
}
