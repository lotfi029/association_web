import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { HrPermissions, IdentityPermissions, KitchenPermissions } from '@core/permissions/permissions';
import { PermissionService } from '@core/permissions/permission.service';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { formatDateOnly } from '@core/date/date';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, DrawerTab } from '@ui/drawer/drawer';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { EmployeeApiService } from '../services/employee-api.service';
import type { EmployeeKitchenItem } from '@data/kitchen/models/kitchen-staff.model';
import type { EmployeeDetail, EmployeeRoleAssignment } from '../models/employee.model';
import { safeHttpResource } from '@util/safe-resource';

const TABS: readonly DrawerTab[] = [
  { id: 'info', label: 'البيانات' },
  { id: 'access', label: 'صلاحية الدخول' },
];
/** W4 (KS-W1 W5): the kitchens this employee works in (`GET /api/kitchen/staff/by-employee/{id}`). */
const KITCHENS_TAB: DrawerTab = { id: 'kitchens', label: 'المطابخ' };

/**
 * G6's employee drawer (HR-REDESIGN: the files and leaves tabs are gone). EmployeeNumber/NationalId are a separate sub-form behind
 * HR.Employees.UpdateIdentity (stacked with .Update on the API side - both required), not part
 * of the general edit form, per the endpoint's own permission stack.
 */
@Component({
  selector: 'app-employee-drawer',
  imports: [AmsButton, AmsDrawer, AmsEmpty, AmsField, AmsPill],
  templateUrl: './employee-drawer.html',
  styleUrl: './employee-drawer.scss',
})
export class EmployeeDrawer {
  private readonly api = inject(EmployeeApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly HrPermissions = HrPermissions;
  protected readonly IdentityPermissions = IdentityPermissions;
  protected readonly formatDateOnly = formatDateOnly;

  readonly employeeId = input.required<string | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  /** `staff/by-employee` is `Kitchen.Kitchens.View` OR `HR.Employees.View` — the tab only for a caller holding one. */
  protected readonly tabs = computed<readonly DrawerTab[]>(() =>
    this.permissions.hasAny([HrPermissions.Employees.View, KitchenPermissions.Kitchens.View]) ? [...TABS, KITCHENS_TAB] : TABS,
  );
  protected readonly activeTabId = signal('info');

  protected readonly detail = safeHttpResource<EmployeeDetail>(() => {
    const id = this.employeeId();
    return id ? `/api/employees/${id}` : undefined;
  });

  protected readonly kitchens = safeHttpResource<readonly EmployeeKitchenItem[]>(() => {
    const id = this.employeeId();
    return this.activeTabId() === 'kitchens' && id ? `/api/kitchen/staff/by-employee/${id}` : undefined;
  });

  // ---- H4: roles held by this employee — access tab, HR.Employees.AssignRoles ----
  protected readonly isSelf = computed(() => this.permissions.employeeId() === this.employeeId());
  protected readonly canAssignRoles = computed(() => this.permissions.has(HrPermissions.Employees.AssignRoles));

  protected readonly assignedRoles = safeHttpResource<readonly EmployeeRoleAssignment[]>(() => {
    const id = this.employeeId();
    return this.activeTabId() === 'access' && id && this.canAssignRoles() ? `/api/employees/${id}/roles` : undefined;
  });

  /** Populates the "add role" picker — gated additionally on `Identity.Roles.View`, a genuinely
   * different permission than `AssignRoles` above. An HR user holding `AssignRoles` but not
   * `Roles.View` still sees their assigned roles; only this picker degrades away (decision 1's
   * family — see PROGRESS.md), rather than the whole tab 403-ing. */
  protected readonly assignableRoles = safeHttpResource<readonly EmployeeRoleAssignment[]>(() =>
    this.activeTabId() === 'access' && this.canAssignRoles() && this.permissions.has(IdentityPermissions.Roles.View)
      ? '/api/roles'
      : undefined,
  );

  protected readonly selectedRoleToAssign = signal('');

  protected readonly assignableRoleOptions = computed<readonly FieldOption[]>(() => {
    const assignedIds = new Set((this.assignedRoles.value() ?? []).map((r) => r.id));
    return [
      { value: '', label: 'اختر دورًا…' },
      ...(this.assignableRoles.value() ?? [])
        .filter((r) => !assignedIds.has(r.id))
        .map((r) => ({ value: r.id, label: r.nameAr ?? r.name })),
    ];
  });

  protected assignRole(): void {
    const id = this.employeeId();
    const roleId = this.selectedRoleToAssign();
    if (!id || !roleId) return;
    void this.runAccessAction(() => firstValueFrom(this.api.assignRole(id, roleId)), 'تم إسناد الدور.').then(() => {
      this.selectedRoleToAssign.set('');
    });
  }

  protected removeRole(roleId: string): void {
    const id = this.employeeId();
    if (!id) return;
    void this.runAccessAction(() => firstValueFrom(this.api.removeRole(id, roleId)), 'تم إلغاء إسناد الدور.');
  }

  // ---- Info tab: view/edit ----
  protected readonly editingInfo = signal(false);
  protected readonly infoForm = signal({
    firstNameAr: '',
    lastNameAr: '',
    email: '',
    phoneNumber: '',
    notes: '',
    address: '',
    hireDate: '',
  });
  protected readonly savingInfo = signal(false);
  protected readonly infoError = signal<string | null>(null);

  protected startEditInfo(): void {
    const d = this.detail.value();
    if (!d) return;
    this.infoForm.set({
      firstNameAr: d.firstNameAr,
      lastNameAr: d.lastNameAr,
      email: d.email ?? '',
      phoneNumber: d.phoneNumber ?? '',
      notes: d.notes ?? '',
      address: d.address ?? '',
      hireDate: d.hireDate,
    });
    this.editingInfo.set(true);
  }

  protected async saveInfo(): Promise<void> {
    const d = this.detail.value();
    const id = this.employeeId();
    if (!d || !id) return;
    this.savingInfo.set(true);
    this.infoError.set(null);
    const f = this.infoForm();
    try {
      await firstValueFrom(
        this.api.update(id, {
          firstNameAr: f.firstNameAr,
          lastNameAr: f.lastNameAr,
          departmentId: d.departmentId,
          hireDate: f.hireDate,
          notes: f.notes || null,
          email: f.email || null,
          phoneNumber: f.phoneNumber || null,
          dateOfBirth: d.dateOfBirth,
          address: f.address || null,
        }),
      );
      this.editingInfo.set(false);
      this.detail.reload();
      this.toast.show('تم حفظ البيانات.', 'success');
      this.saved.emit();
    } catch (error: unknown) {
      this.infoError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.savingInfo.set(false);
    }
  }

  // ---- identity sub-form ----
  protected readonly editingIdentity = signal(false);
  protected readonly identityForm = signal({ employeeNumber: '', nationalId: '' });
  protected readonly savingIdentity = signal(false);
  protected readonly identityError = signal<string | null>(null);

  protected startEditIdentity(): void {
    const d = this.detail.value();
    if (!d) return;
    this.identityForm.set({ employeeNumber: d.employeeNumber, nationalId: d.nationalId });
    this.editingIdentity.set(true);
  }

  protected async saveIdentity(): Promise<void> {
    const id = this.employeeId();
    if (!id) return;
    this.savingIdentity.set(true);
    this.identityError.set(null);
    try {
      await firstValueFrom(this.api.updateIdentity(id, this.identityForm()));
      this.editingIdentity.set(false);
      this.detail.reload();
      this.toast.show('تم تحديث البيانات التعريفية.', 'success');
    } catch (error: unknown) {
      this.identityError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.savingIdentity.set(false);
    }
  }

  // ---- Access tab ----
  protected readonly accessBusy = signal(false);
  protected readonly accessError = signal<string | null>(null);
  protected readonly generatedPassword = signal<string | null>(null);
  protected readonly grantPassword = signal('');
  protected readonly resetPasswordValue = signal('');

  private async runAccessAction(action: () => Promise<unknown>, successMessage: string): Promise<void> {
    const id = this.employeeId();
    if (!id) return;
    this.accessBusy.set(true);
    this.accessError.set(null);
    try {
      await action();
      this.detail.reload();
      // H4: the roles resource is inert whenever the access tab is closed (its own condition
      // returns `undefined`), so reloading it unconditionally here is free the rest of the time.
      this.assignedRoles.reload();
      this.toast.show(successMessage, 'success');
    } catch (error: unknown) {
      this.accessError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.accessBusy.set(false);
    }
  }

  protected grantAccess(): void {
    const id = this.employeeId();
    if (!id || !this.grantPassword()) return;
    void this.runAccessAction(
      () => firstValueFrom(this.api.grantAccess(id, this.grantPassword())),
      'تم منح صلاحية الدخول.',
    );
  }

  protected async grantAccessGenerated(): Promise<void> {
    const id = this.employeeId();
    if (!id) return;
    this.accessBusy.set(true);
    this.accessError.set(null);
    try {
      const result = await firstValueFrom(this.api.grantAccessWithGeneratedPassword(id));
      this.generatedPassword.set(result.password);
      this.detail.reload();
    } catch (error: unknown) {
      this.accessError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.accessBusy.set(false);
    }
  }

  protected revokeAccess(): void {
    const id = this.employeeId();
    if (!id) return;
    void this.runAccessAction(() => firstValueFrom(this.api.revokeAccess(id)), 'تم إلغاء صلاحية الدخول.');
  }

  protected resetPassword(): void {
    const id = this.employeeId();
    if (!id || !this.resetPasswordValue()) return;
    void this.runAccessAction(
      () => firstValueFrom(this.api.resetPassword(id, this.resetPasswordValue())),
      'تم إعادة تعيين كلمة المرور.',
    );
  }

  protected unlock(): void {
    const id = this.employeeId();
    if (!id) return;
    void this.runAccessAction(() => firstValueFrom(this.api.unlock(id)), 'تم إلغاء القفل.');
  }

  // ---- shared ----
  protected onClose(): void {
    this.activeTabId.set('info');
    this.editingInfo.set(false);
    this.editingIdentity.set(false);
    this.generatedPassword.set(null);
    this.closed.emit();
  }
}
