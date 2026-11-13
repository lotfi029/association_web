import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { currentYearCairo, formatDateOnly, formatTimeOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { HrPermissions, SettingsPermissions } from '@core/permissions/permissions';
import { PermissionService } from '@core/permissions/permission.service';
import { PagingQuery } from '@core/paging/paging-query';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField } from '@ui/field/field';
import { AmsMeter } from '@ui/meter/meter';
import { AmsPager } from '@ui/pager/pager';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsAttentionList, AttentionItem } from '@ui/attention-list/attention-list';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { RouterLink } from '@angular/router';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { LeaveRequestForm } from '../request-form/leave-request-form';
import {
  LEAVE_KIND_LABELS_AR,
  LEAVE_STATUS_LABELS_AR,
  LeaveKind,
  LeavePolicySettings,
  LeaveRequestListPage,
  LeaveRequestSummary,
  LeaveStatus,
  LeaveSummaryRow,
} from '../models/leave.model';
import { LeaveApiService } from '../services/leave-api.service';
import { safeHttpResource } from '@util/safe-resource';

/**
 * G7's single page, shaped after the prototype's own `vLeave()` — metrics, a filterable request
 * table with approve/reject/cancel, a per-employee balances table, and (for `Settings.View`)
 * the policy numbers (D3: a read-only line here; edited in Settings › «سياسة الإجازات»). Content is split by
 * permission rather than by route: `Leaves.View` gets the manager/HR surface, a plain Employee
 * with only `Leaves.ViewOwn` gets "my requests" plus the request form — matching the route
 * guard's own either/or (`leaves.routes.ts`).
 */
@Component({
  selector: 'app-leaves-page',
  imports: [AmsAttentionList, AmsButton, AmsCard, AmsQuickCreate, AmsEmpty, AmsField, AmsMeter, AmsPager, AmsPill, AmsReasonDialog, LeaveRequestForm, RouterLink],
  templateUrl: './leaves-page.html',
  styleUrl: './leaves-page.scss',
})
export class LeavesPage {
  private readonly api = inject(LeaveApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly HrPermissions = HrPermissions;
  protected readonly SettingsPermissions = SettingsPermissions;
  protected readonly kindLabels = LEAVE_KIND_LABELS_AR;
  protected readonly statusLabels = LEAVE_STATUS_LABELS_AR;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatTimeOnly = formatTimeOnly;

  protected readonly canViewAll = computed(() => this.permissions.has(HrPermissions.Leaves.View));
  protected readonly canApprove = computed(() => this.permissions.has(HrPermissions.Leaves.Approve));
  protected readonly canReject = computed(() => this.permissions.has(HrPermissions.Leaves.Reject));
  protected readonly canCancel = computed(() => this.permissions.has(HrPermissions.Leaves.Cancel));
  protected readonly canRequest = computed(() => this.permissions.has(HrPermissions.Leaves.Request));
  protected readonly canSetEntitlement = computed(() => this.permissions.has(HrPermissions.Leaves.SetEntitlement));
  protected readonly canViewPolicy = computed(() => this.permissions.has(SettingsPermissions.View));

  // ---- request form toggle ----
  protected readonly showRequestForm = signal(false);
  protected readonly requestDetailed = signal(false);
  protected readonly requestForm = viewChild(LeaveRequestForm);

  protected onRequestSubmitted(): void {
    this.showRequestForm.set(false);
    this.list.reload();
    this.mine.reload();
    this.summary.reload();
  }

  // ---- filters + list (manager/HR) ----
  protected readonly statusFilter = signal<LeaveStatus | ''>('');
  protected readonly kindFilter = signal<LeaveKind | ''>('');
  /** WEBF-5: 0-based on the wire; any filter change returns to the first page. UIA-P: page and size in the URL. */
  protected readonly paging = new PagingQuery(() => [this.statusFilter(), this.kindFilter()], { firstPage: 0, total: (): number => this.listTotal() });

  protected readonly list = safeHttpResource<LeaveRequestListPage>(() => {
    if (!this.canViewAll()) return undefined;
    return {
      url: '/api/leaves/requests',
      params: {
        ...this.paging.params(),
        ...(this.statusFilter() ? { status: this.statusFilter() } : {}),
        ...(this.kindFilter() ? { kind: this.kindFilter() } : {}),
      },
    };
  });

  protected readonly listItems = computed<readonly LeaveRequestSummary[]>(() => this.list.value()?.items ?? []);
  /** The leave list carries its total in the body (`LeaveRequestListPage.totalCount`), not `X-Total-Count`. */
  protected readonly listTotal = computed(() => this.list.value()?.totalCount ?? 0);

  // ---- "my requests" (plain Employee) ----
  protected readonly mine = safeHttpResource<readonly LeaveRequestSummary[]>(() =>
    !this.canViewAll() ? '/api/leaves/requests/mine' : undefined,
  );

  // ---- balances (manager/HR) ----
  protected readonly summary = safeHttpResource<readonly LeaveSummaryRow[]>(() =>
    this.canViewAll() ? '/api/leaves/summary' : undefined,
  );

  // ---- policy ----
  protected readonly policy = safeHttpResource<LeavePolicySettings>(() => (this.canViewPolicy() ? '/api/leaves/policy' : undefined));
  // ---- D3 (artboard HrLeave): «بانتظار قرارك» — the pending requests with the same approve / reject ----
  private readonly rejectDialog = viewChild<AmsReasonDialog>('rejectDialog');

  protected readonly pending = safeHttpResource<LeaveRequestListPage>(() =>
    this.canViewAll() ? { url: '/api/leaves/requests', params: { status: 'Pending', page: 0, pageSize: 50 } } : undefined,
  );

  protected readonly pendingItems = computed<AttentionItem[]>(() => {
    const me = this.permissions.employeeId();
    return (this.pending.value()?.items ?? []).map((r) => {
      const own = !!me && r.employeeId === me;
      const actions: { id: string; label: string; variant: 'primary' | 'danger' }[] = [];
      if (!own && this.canReject()) actions.push({ id: 'reject', label: 'رفض', variant: 'danger' });
      if (!own && this.canApprove()) actions.push({ id: 'approve', label: 'اعتماد', variant: 'primary' });
      const when =
        r.kind === 'HourlyPermission'
          ? `${formatDateOnly(r.startDate)} ${formatTimeOnly(r.startTime)}–${formatTimeOnly(r.endTime)}`
          : `${formatDateOnly(r.startDate)} – ${formatDateOnly(r.endDate)}`;
      return {
        id: r.id,
        icon: 'calendar' as const,
        title: r.employeeName,
        meta: [this.kindLabel(r.kind), when, r.reason].filter(Boolean).join(' · '),
        tag: this.kindLabel(r.kind),
        tagTone: r.kind === 'HourlyPermission' ? ('info' as const) : ('accent' as const),
        actions,
      };
    });
  });

  protected async onPendingAction(event: { item: AttentionItem; action: string }): Promise<void> {
    if (event.action === 'approve') {
      await this.approve(event.item.id);
    } else if (event.action === 'reject') {
      const reason = await this.rejectDialog()?.request();
      if (!reason) return;
      this.rejectReason.set(reason);
      await this.confirmReject(event.item.id);
    }
    this.pending.reload();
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
      this.pending.reload();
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
      this.pending.reload();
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
      this.pending.reload();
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
