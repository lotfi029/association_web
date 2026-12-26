import { HttpErrorResponse } from '@angular/common/http';
import { NgComponentOutlet, NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, input, linkedSignal, output, signal, Type, untracked } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { HrPermissions, IdentityPermissions } from '@core/permissions/permissions';
import { PermissionService } from '@core/permissions/permission.service';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { formatDateOnly } from '@core/date/date';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsDrawer, type DrawerChip, type DrawerTab } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsIcon } from '@ui/icon/icon';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { EmployeeApiService } from '../services/employee-api.service';
import {
  DepartmentSummary,
  EMPLOYMENT_STATUSES,
  EMPLOYMENT_STATUS_LABELS_AR,
  EmployeeDetail,
  EmployeeRoleAssignment,
  EmploymentStatus,
} from '../models/employee.model';
import { safeHttpResource } from '@util/safe-resource';

/** Route data of the pages that open a person: the lazy «الصلاحيات الخاصة» screen (app-root supplies it - a feature may not
 * import another). */
export interface EmployeeRecordRouteData {
  readonly overrides: () => Promise<Type<unknown>>;
}

type EditDialog = 'info' | 'identity' | 'status' | 'grant' | 'reset' | 'role' | null;
type RecordTab = 'file' | 'access' | 'exceptions';

const ACCOUNT_ACTIONS = [
  HrPermissions.Employees.ChangeStatus,
  HrPermissions.Employees.GrantAccess,
  HrPermissions.Employees.RevokeAccess,
  HrPermissions.Employees.ResetPassword,
  HrPermissions.Employees.Unlock,
  HrPermissions.Employees.AssignRoles,
  HrPermissions.Employees.AssignPermissions,
] as const;

/**
 * An employee (association_docs#174): the side window of «الموظفون» (`?open=<id>`), and with `inPage` the page
 * `/employees/:id` - one body, so the two never differ. Three tabs: «الملف», «الدخول والأدوار», and «الصلاحيات الخاصة» for who
 * may manage exceptions. A button shows only when the reader may use it: the permission, not their own file, and
 * `mayManage` from the API (a person who holds what the reader lacks); in the last two cases a line says why. A person
 * outside the reader's scope is the API's 404 and reads «غير موجود أو خارج نطاقك».
 */
@Component({
  selector: 'app-employee-record',
  imports: [AmsButton, AmsConfirmDialog, AmsDialog, AmsDrawer, AmsField, AmsIcon, AmsPill, AmsRecordTop, NgComponentOutlet, NgTemplateOutlet],
  templateUrl: './employee-record.html',
  styleUrl: './employee-record.scss',
})
export class EmployeeRecord {
  private readonly api = inject(EmployeeApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly loadOverrides = (inject(ActivatedRoute).snapshot.data as Partial<EmployeeRecordRouteData>).overrides;
  protected readonly permissions = inject(PermissionService);
  protected readonly HrPermissions = HrPermissions;
  protected readonly IdentityPermissions = IdentityPermissions;
  protected readonly formatDateOnly = formatDateOnly;

  /** Null closes the window. */
  readonly employeeId = input<string | null>(null);
  readonly inPage = input(false);
  /** The tab to open first; an unknown one, or one the reader may not see, is «الملف». */
  readonly startTab = input<string | null>(null);
  readonly closed = output<void>();
  /** The person changed, so the list under the window is read again. */
  readonly changed = output<void>();

  protected readonly record = safeHttpResource<EmployeeDetail>(() => {
    const id = this.employeeId();
    return id ? `/api/employees/${id}` : undefined;
  });
  protected readonly person = computed(() => (this.record.hasValue() ? this.record.value() : undefined));
  /** For the windows, which open only once the person is read. */
  private readonly detail = computed(() => this.person()!);
  protected readonly missing = computed(() => {
    const status = (this.record.error() as { status?: number } | undefined)?.status;
    return status === 404 || status === 403;
  });

  // ---- the header ----
  protected readonly name = computed(() => {
    const d = this.person();
    return d ? `${d.firstNameAr} ${d.lastNameAr}` : '';
  });
  protected readonly chips = computed<readonly DrawerChip[]>(() => {
    const d = this.person();
    return d ? [{ label: this.statusLabel(d.employmentStatus), tone: this.statusVariant(d.employmentStatus) }] : [];
  });
  protected readonly meta = computed(() => {
    const d = this.person();
    return d ? `${d.employeeNumber} · ${d.departmentNameAr}` : null;
  });

  // ---- the tabs ----
  private readonly mayExceptions = computed(() => this.permissions.has(HrPermissions.Employees.AssignPermissions));
  protected readonly tabs = computed<readonly DrawerTab[]>(() =>
    this.person()
      ? [
          { id: 'file' satisfies RecordTab, label: 'الملف' },
          { id: 'access' satisfies RecordTab, label: 'الدخول والأدوار' },
          ...(this.mayExceptions() ? [{ id: 'exceptions' satisfies RecordTab, label: 'الصلاحيات الخاصة' }] : []),
        ]
      : [],
  );
  /** Another person starts at their own first tab. */
  private readonly picked = linkedSignal<string | null, string | null>({
    source: () => this.employeeId(),
    computation: () => untracked(() => this.startTab()),
  });
  protected readonly tab = computed(() => this.tabs().find((t) => t.id === this.picked())?.id ?? 'file');
  protected pickTab(id: string): void {
    this.picked.set(id);
  }
  protected readonly pageLink = computed(() => {
    const id = this.employeeId();
    return id ? `/employees/${id}${this.tab() === 'file' ? '' : `?tab=${this.tab()}`}` : null;
  });

  /** The exceptions screen, read when its tab is first opened; it then stays, so what was marked in it is not lost when the
   * reader looks at another tab. */
  protected readonly overrides = signal<Type<unknown> | null>(null);
  protected readonly exceptionsFor = signal<string | null>(null);

  // ---- who may do what ----
  protected readonly isSelf = computed(() => !!this.person() && this.permissions.employeeId() === this.person()?.id);
  /** Holds something the reader lacks, so the API refuses changes to their sign-in and roles. */
  protected readonly above = computed(() => this.person()?.mayManage === false && !this.isSelf());
  protected readonly saysAbove = computed(() => this.above() && ACCOUNT_ACTIONS.some((p) => this.permissions.has(p)));
  protected readonly canUpdate = computed(() => this.permissions.has(HrPermissions.Employees.Update));
  protected readonly canIdentity = computed(
    () => this.canUpdate() && this.permissions.has(HrPermissions.Employees.UpdateIdentity),
  );
  protected readonly canStatus = computed(
    () => this.permissions.has(HrPermissions.Employees.ChangeStatus) && !this.isSelf() && !this.above(),
  );
  protected readonly canAssignRoles = computed(() => this.permissions.has(HrPermissions.Employees.AssignRoles));
  protected readonly canChangeRoles = computed(() => this.canAssignRoles() && !this.isSelf() && !this.above());
  protected readonly canPickRoles = computed(() => this.canChangeRoles() && this.permissions.has(IdentityPermissions.Roles.View));
  protected mayAccount(permission: (typeof ACCOUNT_ACTIONS)[number]): boolean {
    return this.permissions.has(permission) && !this.above();
  }

  constructor() {
    // Another person: no window, password or refusal of the last one stays.
    effect(() => {
      this.employeeId();
      untracked(() => {
        this.dialog.set(null);
        this.error.set(null);
        this.generatedPassword.set(null);
        this.confirmRevoke.set(false);
        this.roleToRemove.set(null);
      });
    });
    effect(() => {
      const id = this.employeeId();
      if (this.tab() !== 'exceptions') {
        if (untracked(this.exceptionsFor) !== id) this.exceptionsFor.set(null);
        return;
      }
      this.exceptionsFor.set(id);
      if (!untracked(this.overrides)) void this.loadOverrides?.().then((c) => this.overrides.set(c));
    });
  }

  protected readonly dialog = signal<EditDialog>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  // ---- reads ----
  protected readonly departments = safeHttpResource<readonly DepartmentSummary[]>(() =>
    this.dialog() === 'info' ? '/api/departments/lookup' : undefined,
  );
  protected readonly departmentOptions = computed<readonly FieldOption[]>(() => {
    const current = this.person()?.departmentId;
    return (this.departments.value() ?? [])
      .filter((d) => d.isActive || d.id === current)
      .map((d) => ({ value: d.id, label: d.nameAr }));
  });

  protected readonly assignedRoles = safeHttpResource<readonly EmployeeRoleAssignment[]>(() =>
    this.canAssignRoles() && this.person() ? `/api/employees/${this.employeeId()}/roles` : undefined,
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

  private reread(): void {
    this.record.reload();
    this.changed.emit();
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
      this.reread();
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
      this.reread();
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
