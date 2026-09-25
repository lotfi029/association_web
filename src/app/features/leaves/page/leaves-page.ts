import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { currentYearCairo, formatDateOnly, formatTimeOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { HrPermissions, SettingsPermissions } from '@core/permissions/permissions';
import { PermissionService } from '@core/permissions/permission.service';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField } from '@ui/field/field';
import { AmsMeter } from '@ui/meter/meter';
import { AmsMetric } from '@ui/metric/metric';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { LeaveRequestForm } from '../request-form/leave-request-form';
import {
  LEAVES_DEFAULT_PAGE_SIZE,
  LEAVE_KIND_LABELS_AR,
  LEAVE_POLICY_BOUNDS,
  LEAVE_STATUS_LABELS_AR,
  LeaveKind,
  LeavePolicySettings,
  LeaveRequestListPage,
  LeaveRequestSummary,
  LeaveStatus,
  LeaveSummaryRow,
} from '../models/leave.model';
import { LeaveApiService } from '../services/leave-api.service';

/**
 * G7's single page, shaped after the prototype's own `vLeave()` — metrics, a filterable request
 * table with approve/reject/cancel, a per-employee balances table, and (for `Settings.View`)
 * the policy numbers, editable if `Settings.Update` is also present. Content is split by
 * permission rather than by route: `Leaves.View` gets the manager/HR surface, a plain Employee
 * with only `Leaves.ViewOwn` gets "my requests" plus the request form — matching the route
 * guard's own either/or (`leaves.routes.ts`).
 */
@Component({
  selector: 'app-leaves-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsMeter, AmsMetric, AmsPill, LeaveRequestForm],
  templateUrl: './leaves-page.html',
  styleUrl: './leaves-page.scss',
})
export class LeavesPage {
  private readonly api = inject(LeaveApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly navBadge = inject(NavBadgeService);
  protected readonly permissions = inject(PermissionService);
  protected readonly HrPermissions = HrPermissions;
  protected readonly SettingsPermissions = SettingsPermissions;
  protected readonly kindLabels = LEAVE_KIND_LABELS_AR;
  protected readonly statusLabels = LEAVE_STATUS_LABELS_AR;
  protected readonly policyBounds = LEAVE_POLICY_BOUNDS;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatTimeOnly = formatTimeOnly;

  protected readonly canViewAll = computed(() => this.permissions.has(HrPermissions.Leaves.View));
  protected readonly canApprove = computed(() => this.permissions.has(HrPermissions.Leaves.Approve));
  protected readonly canReject = computed(() => this.permissions.has(HrPermissions.Leaves.Reject));
  protected readonly canCancel = computed(() => this.permissions.has(HrPermissions.Leaves.Cancel));
  protected readonly canRequest = computed(() => this.permissions.has(HrPermissions.Leaves.Request));
  protected readonly canSetEntitlement = computed(() => this.permissions.has(HrPermissions.Leaves.SetEntitlement));
  protected readonly canViewPolicy = computed(() => this.permissions.has(SettingsPermissions.View));
  protected readonly canEditPolicy = computed(() => this.permissions.has(SettingsPermissions.Update));

  // ---- request form toggle ----
  protected readonly showRequestForm = signal(false);

  protected onRequestSubmitted(): void {
    this.showRequestForm.set(false);
    this.list.reload();
    this.mine.reload();
    this.summary.reload();
  }

  // ---- filters + list (manager/HR) ----
  protected readonly statusFilter = signal<LeaveStatus | ''>('');
  protected readonly kindFilter = signal<LeaveKind | ''>('');
  protected readonly page = signal(0);

  protected readonly list = httpResource<LeaveRequestListPage>(() => {
    if (!this.canViewAll()) return undefined;
    return {
      url: '/api/leaves/requests',
      params: {
        page: this.page(),
        pageSize: LEAVES_DEFAULT_PAGE_SIZE,
        ...(this.statusFilter() ? { status: this.statusFilter() } : {}),
        ...(this.kindFilter() ? { kind: this.kindFilter() } : {}),
      },
    };
  });

  protected readonly listItems = computed<readonly LeaveRequestSummary[]>(() => this.list.value()?.items ?? []);

  // ---- "my requests" (plain Employee) ----
  protected readonly mine = httpResource<readonly LeaveRequestSummary[]>(() =>
    !this.canViewAll() ? '/api/leaves/requests/mine' : undefined,
  );

  // ---- balances (manager/HR) ----
  protected readonly summary = httpResource<readonly LeaveSummaryRow[]>(() =>
    this.canViewAll() ? '/api/leaves/summary' : undefined,
  );

  /** Sidebar 'leave' badge — reports a count already loaded here, per `NavBadgeService`'s own
   * doc comment; `pendingCount` is all-time per `LeaveSummaryRow`'s own note, matching what the
   * badge should mean ("needs my attention"), not a fresh fetch of its own. */
  constructor() {
    effect(() => {
      const rows = this.summary.value();
      if (rows) this.navBadge.setCount('leave', rows.reduce((sum, r) => sum + r.pendingCount, 0));
    });
  }

  // ---- policy ----
  protected readonly policy = httpResource<LeavePolicySettings>(() => (this.canViewPolicy() ? '/api/leaves/policy' : undefined));
  protected readonly editingPolicy = signal(false);
  protected readonly policyForm = signal<LeavePolicySettings>({
    maxHoursPerRequest: 4,
    maxHoursPerMonth: 12,
    defaultAnnualDays: 21,
  });
  protected readonly policyError = signal<string | null>(null);
  protected readonly savingPolicy = signal(false);

  protected startEditPolicy(): void {
    const p = this.policy.value();
    if (p) this.policyForm.set(p);
    this.editingPolicy.set(true);
  }

  protected async savePolicy(): Promise<void> {
    this.savingPolicy.set(true);
    this.policyError.set(null);
    try {
      await firstValueFrom(this.api.updatePolicy(this.policyForm()));
      this.editingPolicy.set(false);
      this.policy.reload();
      this.toast.show('تم حفظ سياسة الإجازات.', 'success');
    } catch (error: unknown) {
      this.policyError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.savingPolicy.set(false);
    }
  }

  // ---- pending queue actions ----
  protected readonly actionBusyId = signal<string | null>(null);
  protected readonly rejectingId = signal<string | null>(null);
  protected readonly rejectReason = signal('');
  protected readonly actionError = signal<string | null>(null);

  protected async approve(id: string): Promise<void> {
    this.actionBusyId.set(id);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.approve(id));
      this.list.reload();
      this.summary.reload();
      this.toast.show('تم اعتماد الطلب.', 'success');
    } catch (error: unknown) {
      // Leave.AnnualBalanceExceeded can land here too — approve re-checks policy unconditionally,
      // with no override, so an approval can fail even though the request was valid when
      // submitted (G7's rule — this is not a client bug when it happens).
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.actionBusyId.set(null);
    }
  }

  protected startReject(id: string): void {
    this.rejectingId.set(id);
    this.rejectReason.set('');
    this.actionError.set(null);
  }

  protected async confirmReject(id: string): Promise<void> {
    if (!this.rejectReason()) return;
    this.actionBusyId.set(id);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.reject(id, this.rejectReason()));
      this.rejectingId.set(null);
      this.list.reload();
      this.summary.reload();
      this.toast.show('تم رفض الطلب.', 'success');
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.actionBusyId.set(null);
    }
  }

  protected async cancelRequest(id: string): Promise<void> {
    this.actionBusyId.set(id);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.cancel(id, null));
      this.list.reload();
      this.mine.reload();
      this.summary.reload();
      this.toast.show('تم إلغاء الطلب.', 'success');
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.actionBusyId.set(null);
    }
  }

  // ---- entitlement override (HR.Leaves.SetEntitlement, hidden on one's own row) ----
  protected readonly editingEntitlementFor = signal<string | null>(null);
  protected readonly entitlementDays = signal(0);
  protected readonly entitlementReason = signal('');
  protected readonly entitlementError = signal<string | null>(null);
  protected readonly savingEntitlement = signal(false);

  protected isOwnRow(employeeId: string): boolean {
    return this.permissions.employeeId() === employeeId;
  }

  protected startEditEntitlement(row: LeaveSummaryRow): void {
    this.editingEntitlementFor.set(row.employeeId);
    this.entitlementDays.set(row.annualEntitlement);
    this.entitlementReason.set('');
    this.entitlementError.set(null);
  }

  protected async saveEntitlement(employeeId: string): Promise<void> {
    if (!this.entitlementReason()) {
      this.entitlementError.set('سبب التعديل مطلوب.');
      return;
    }
    this.savingEntitlement.set(true);
    this.entitlementError.set(null);
    try {
      await firstValueFrom(
        this.api.setEntitlement(employeeId, currentYearCairo(), this.entitlementDays(), this.entitlementReason()),
      );
      this.editingEntitlementFor.set(null);
      this.summary.reload();
      this.toast.show('تم تحديث رصيد الإجازة.', 'success');
    } catch (error: unknown) {
      this.entitlementError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.savingEntitlement.set(false);
    }
  }

  protected statusVariant(status: string): PillVariant {
    switch (status as LeaveStatus) {
      case 'Approved':
        return 'success';
      case 'Rejected':
        return 'danger';
      case 'Pending':
        return 'warning';
      default:
        return 'archived';
    }
  }

  protected kindLabel(kind: string): string {
    return this.kindLabels[kind as LeaveKind] ?? kind;
  }

  protected statusLabel(status: string): string {
    return this.statusLabels[status as LeaveStatus] ?? status;
  }
}
