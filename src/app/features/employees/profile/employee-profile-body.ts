import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { HrPermissions, IdentityPermissions, KitchenPermissions } from '@core/permissions/permissions';
import { PermissionService } from '@core/permissions/permission.service';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { formatDateOnly } from '@core/date/date';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { EmployeeApiService } from '../services/employee-api.service';
import type { EmployeeKitchenItem } from '@data/kitchen/models/kitchen-staff.model';
import {
  DepartmentSummary,
  EMPLOYMENT_STATUSES,
  EMPLOYMENT_STATUS_LABELS_AR,
  EmployeeDetail,
  EmployeeRoleAssignment,
  EmploymentStatus,
} from '../models/employee.model';
import { safeHttpResource } from '@util/safe-resource';

type EditDialog = 'info' | 'identity' | 'status' | 'grant' | 'reset' | 'role' | null;

/**
 * HR-REDESIGN (design B): «ملف الموظف» as cards - a side card (initials, name, number, status, department and the
 * actions) beside the sections «البيانات الشخصية», «العمل», «الدخول للنظام», «الأدوار» and «المطابخ». Every edit opens a
 * floating window (`ams-dialog`, a bottom sheet on a phone) - never an inline form or a side panel. It replaces the old
 * employee drawer and its tabs. EmployeeNumber / NationalId keep their own window behind `HR.Employees.UpdateIdentity`
 * (stacked with `.Update` on the API).
 */
@Component({
  selector: 'app-employee-profile-body',
  imports: [AmsButton, AmsConfirmDialog, AmsDialog, AmsField, AmsPill],
  templateUrl: './employee-profile-body.html',
  styleUrl: './employee-profile-body.scss',
})
export class EmployeeProfileBody {
  private readonly api = inject(EmployeeApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly HrPermissions = HrPermissions;
  protected readonly IdentityPermissions = IdentityPermissions;
  protected readonly formatDateOnly = formatDateOnly;

  readonly detail = input.required<EmployeeDetail>();
  readonly saved = output<void>();

  protected readonly initials = computed(() => {
    const d = this.detail();
    return `${d.firstNameAr.charAt(0)}${d.lastNameAr.charAt(0)}`;
  });

  protected readonly canUpdate = computed(() => this.permissions.has(HrPermissions.Employees.Update));
  protected readonly canIdentity = computed(
    () => this.canUpdate() && this.permissions.has(HrPermissions.Employees.UpdateIdentity),
  );
  protected readonly canStatus = computed(() => this.permissions.has(HrPermissions.Employees.ChangeStatus));
  protected readonly isSelf = computed(() => this.permissions.employeeId() === this.detail().id);
  protected readonly canAssignRoles = computed(() => this.permissions.has(HrPermissions.Employees.AssignRoles));
  protected readonly canPickRoles = computed(
    () => this.canAssignRoles() && !this.isSelf() && this.permissions.has(IdentityPermissions.Roles.View),
  );
  protected readonly showKitchens = computed(() =>
    this.permissions.hasAny([HrPermissions.Employees.View, KitchenPermissions.Kitchens.View]),
  );

  protected readonly dialog = signal<EditDialog>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  // ---- reads ----
  protected readonly departments = safeHttpResource<readonly DepartmentSummary[]>(() =>
    this.dialog() === 'info' ? '/api/departments/lookup' : undefined,
  );
  protected readonly departmentOptions = computed<readonly FieldOption[]>(() => {
    const current = this.detail().departmentId;
    return (this.departments.value() ?? [])
      .filter((d) => d.isActive || d.id === current)
      .map((d) => ({ value: d.id, label: d.nameAr }));
  });

  protected readonly assignedRoles = safeHttpResource<readonly EmployeeRoleAssignment[]>(() =>
    this.canAssignRoles() ? `/api/employees/${this.detail().id}/roles` : undefined,
  );
  protected readonly allRoles = safeHttpResource<readonly EmployeeRoleAssignment[]>(() =>
    this.dialog() === 'role' && this.canPickRoles() ? '/api/roles' : undefined,
  );
  protected readonly roleOptions = computed<readonly FieldOption[]>(() => {
    const assigned = new Set((this.assignedRoles.value() ?? []).map((r) => r.id));
    return [
      { value: '', label: 'اختر دورًا…' },
      ...(this.allRoles.value() ?? []).filter((r) => !assigned.has(r.id)).map((r) => ({ value: r.id, label: r.nameAr ?? r.name })),
    ];
  });

  protected readonly kitchens = safeHttpResource<readonly EmployeeKitchenItem[]>(() =>
    this.showKitchens() ? `/api/kitchen/staff/by-employee/${this.detail().id}` : undefined,
  );

  // ---- form models ----
  protected readonly infoForm = signal({
    firstNameAr: '',
    lastNameAr: '',
    departmentId: '',
    hireDate: '',
    dateOfBirth: '',
    email: '',
    phoneNumber: '',
    address: '',
    notes: '',
  });
  protected readonly identityForm = signal({ employeeNumber: '', nationalId: '' });
  protected readonly statusForm = signal<{ status: EmploymentStatus; terminationDate: string }>({ status: 'Active', terminationDate: '' });
  protected readonly statusOptions: readonly FieldOption[] = EMPLOYMENT_STATUSES.map((s) => ({ value: s, label: EMPLOYMENT_STATUS_LABELS_AR[s] }));
  protected readonly password = signal('');
  protected readonly roleToAssign = signal('');
  protected readonly generatedPassword = signal<string | null>(null);
  protected readonly confirmRevoke = signal(false);
  protected readonly roleToRemove = signal<EmployeeRoleAssignment | null>(null);

  protected setInfo<K extends keyof ReturnType<typeof this.infoForm>>(key: K, value: string): void {
    this.infoForm.update((f) => ({ ...f, [key]: value }));
  }

  protected open(which: Exclude<EditDialog, null>): void {
    const d = this.detail();
    this.error.set(null);
    switch (which) {
      case 'info':
        this.infoForm.set({
          firstNameAr: d.firstNameAr,
          lastNameAr: d.lastNameAr,
          departmentId: d.departmentId,
          hireDate: d.hireDate,
          dateOfBirth: d.dateOfBirth ?? '',
          email: d.email ?? '',
          phoneNumber: d.phoneNumber ?? '',
          address: d.address ?? '',
          notes: d.notes ?? '',
        });
        break;
      case 'identity':
        this.identityForm.set({ employeeNumber: d.employeeNumber, nationalId: d.nationalId });
        break;
      case 'status':
        this.statusForm.set({ status: d.employmentStatus as EmploymentStatus, terminationDate: d.terminationDate ?? '' });
        break;
      case 'grant':
      case 'reset':
        this.password.set('');
        break;
      case 'role':
        this.roleToAssign.set('');
        break;
    }
    this.dialog.set(which);
  }

  protected close(): void {
    this.dialog.set(null);
  }

  /** Runs one write; on success closes the window, reloads and shows the toast. A failure keeps the window open. */
  private async run(action: () => Promise<unknown>, success: string, keepOpen = false): Promise<boolean> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
      if (!keepOpen) this.dialog.set(null);
      this.assignedRoles.reload();
      this.toast.show(success, 'success');
      this.saved.emit();
      return true;
    } catch (e: unknown) {
      this.error.set(e instanceof HttpErrorResponse ? this.errorDisplay.messageFor(e) : 'حدث خطأ.');
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  protected saveInfo(): void {
    const f = this.infoForm();
    if (!f.firstNameAr.trim() || !f.lastNameAr.trim() || !f.departmentId || !f.hireDate) {
      this.error.set('أكمل الحقول المطلوبة: الاسم الأول، اسم العائلة، القسم، تاريخ التعيين.');
      return;
    }
    void this.run(
      () =>
        firstValueFrom(
          this.api.update(this.detail().id, {
            firstNameAr: f.firstNameAr.trim(),
            lastNameAr: f.lastNameAr.trim(),
            departmentId: f.departmentId,
            hireDate: f.hireDate,
            dateOfBirth: f.dateOfBirth || null,
            email: f.email || null,
            phoneNumber: f.phoneNumber || null,
            address: f.address || null,
            notes: f.notes || null,
          }),
        ),
      'تم حفظ البيانات.',
    );
  }

  protected saveIdentity(): void {
    void this.run(() => firstValueFrom(this.api.updateIdentity(this.detail().id, this.identityForm())), 'تم تحديث البيانات التعريفية.');
  }

  protected saveStatus(): void {
    const f = this.statusForm();
    if (f.status === 'Terminated' && !f.terminationDate) {
      this.error.set('أدخل تاريخ انتهاء الخدمة.');
      return;
    }
    void this.run(
      () => firstValueFrom(this.api.changeStatus(this.detail().id, f.status, f.status === 'Terminated' ? f.terminationDate : null)),
      'تم تغيير الحالة.',
    );
  }

  protected saveGrant(): void {
    if (!this.password()) {
      this.error.set('أدخل كلمة مرور أولية.');
      return;
    }
    void this.run(() => firstValueFrom(this.api.grantAccess(this.detail().id, this.password())), 'تم منح صلاحية الدخول.');
  }

  protected async grantGenerated(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const result = await firstValueFrom(this.api.grantAccessWithGeneratedPassword(this.detail().id));
      this.generatedPassword.set(result.password);
      this.saved.emit();
    } catch (e: unknown) {
      this.error.set(e instanceof HttpErrorResponse ? this.errorDisplay.messageFor(e) : 'حدث خطأ.');
    } finally {
      this.busy.set(false);
    }
  }

  protected saveReset(): void {
    if (!this.password()) {
      this.error.set('أدخل كلمة مرور جديدة.');
      return;
    }
    void this.run(() => firstValueFrom(this.api.resetPassword(this.detail().id, this.password())), 'تم إعادة تعيين كلمة المرور.');
  }

  protected revoke(): void {
    void this.run(() => firstValueFrom(this.api.revokeAccess(this.detail().id)), 'تم إلغاء صلاحية الدخول.').then(() =>
      this.confirmRevoke.set(false),
    );
  }

  protected unlock(): void {
    void this.run(() => firstValueFrom(this.api.unlock(this.detail().id)), 'تم إلغاء القفل.');
  }

  protected saveRole(): void {
    const roleId = this.roleToAssign();
    if (!roleId) {
      this.error.set('اختر دورًا.');
      return;
    }
    void this.run(() => firstValueFrom(this.api.assignRole(this.detail().id, roleId)), 'تم إسناد الدور.');
  }

  protected removeRole(): void {
    const role = this.roleToRemove();
    if (!role) return;
    void this.run(() => firstValueFrom(this.api.removeRole(this.detail().id, role.id)), 'تم إلغاء إسناد الدور.').then(() =>
      this.roleToRemove.set(null),
    );
  }

  protected roleName(r: EmployeeRoleAssignment): string {
    return r.nameAr ?? r.name;
  }

  protected statusLabel(status: string): string {
    return EMPLOYMENT_STATUS_LABELS_AR[status as EmploymentStatus] ?? status;
  }

  protected statusVariant(status: string): PillVariant {
    switch (status as EmploymentStatus) {
      case 'Active':
        return 'success';
      case 'Suspended':
        return 'warning';
      case 'Terminated':
        return 'archived';
      default:
        return 'info';
    }
  }

  protected isLocked(d: EmployeeDetail): boolean {
    return !!d.lockoutEnd && new Date(d.lockoutEnd).getTime() > Date.now();
  }
}
