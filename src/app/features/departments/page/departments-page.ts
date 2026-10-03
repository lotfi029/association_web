import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { writeSignOutNotice } from '@core/auth/sign-out-notice';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { HrPermissions } from '@core/permissions/permissions';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsIcon } from '@ui/icon/icon';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import type {
  CreateDepartmentBody,
  DepartmentSummary,
  UpdateDepartmentBody,
} from '../models/department.model';
import { DepartmentApiService } from '../services/department-api.service';

interface DepartmentFormModel {
  code: string;
  nameAr: string;
}

const EMPTY_FORM: DepartmentFormModel = { code: '', nameAr: '' };

/**
 * H2 — one flat list (`.rows.tree`, matching the prototype's own `vDepts()` almost exactly, not
 * `ams-table`: Department has no parent/tree in the API, so the "tree" here is decorative depth
 * over a flat list). The prototype's member-count pill has no data source — `DepartmentSummary`
 * carries no count and `GetDepartmentsHandler` computes none; deriving it would mean an N+1
 * (`GET /api/employees?departmentId=…&pageSize=1` per department just to read `totalCount`).
 * Dropped in favour of the code + active pill, a deliberate divergence from the prototype, not an
 * oversight.
 */
@Component({
  selector: 'app-departments-page',
  imports: [AmsButton, AmsDrawer, AmsEmpty, AmsField, AmsIcon, AmsPill],
  templateUrl: './departments-page.html',
  styleUrl: './departments-page.scss',
})
export class DepartmentsPage {
  private readonly api = inject(DepartmentApiService);
  private readonly authService = inject(AuthService);
  private readonly scopeStore = inject(ScopeStore);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly HrPermissions = HrPermissions;

  protected readonly includeInactive = signal(false);
  protected readonly departments = httpResource<readonly DepartmentSummary[]>(() => ({
    url: '/api/departments',
    params: { includeInactive: this.includeInactive() },
  }));
  protected readonly items = computed(() => this.departments.value() ?? []);

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly showCreateForm = signal(false);
  protected readonly createForm = signal<DepartmentFormModel>(EMPTY_FORM);
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  protected updateCreateField<K extends keyof DepartmentFormModel>(key: K, value: DepartmentFormModel[K]): void {
    this.createForm.set({ ...this.createForm(), [key]: value });
  }

  protected async submitCreate(): Promise<void> {
    const f = this.createForm();
    if (!f.code.trim() || !f.nameAr.trim()) {
      this.createError.set('الرمز والاسم بالعربية مطلوبان.');
      return;
    }
    const body: CreateDepartmentBody = { code: f.code.trim(), nameAr: f.nameAr.trim(), nameEn: null };
    this.creating.set(true);
    this.createError.set(null);
    try {
      await firstValueFrom(this.api.create(body));
      this.toast.show('تم إنشاء القسم.', 'success');
      this.showCreateForm.set(false);
      this.createForm.set(EMPTY_FORM);
      this.departments.reload();
    } catch (error: unknown) {
      this.createError.set(
        error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error, { code: f.code }) : 'حدث خطأ.',
      );
    } finally {
      this.creating.set(false);
    }
  }

  // ─── edit (code/nameAr) ───────────────────────────────────────────────────────────────────
  protected readonly editingId = signal<string | null>(null);
  protected readonly editForm = signal<DepartmentFormModel>(EMPTY_FORM);
  protected readonly saving = signal(false);
  protected readonly editError = signal<string | null>(null);

  /** D8/BR-007: the English name as loaded — never rendered, resent unchanged on update so the stored value is kept. */
  private loadedNameEn: string | null = null;

  protected openEdit(dept: DepartmentSummary): void {
    this.editingId.set(dept.id);
    this.loadedNameEn = dept.nameEn ?? null;
    this.editForm.set({ code: dept.code, nameAr: dept.nameAr });
    this.editError.set(null);
    // Editing and manager-assignment are two different inline panels on the same row — only one
    // open at a time keeps the row from growing to hold both at once.
    this.managerPickerId.set(null);
  }

  protected updateEditField<K extends keyof DepartmentFormModel>(key: K, value: DepartmentFormModel[K]): void {
    this.editForm.set({ ...this.editForm(), [key]: value });
  }

  protected async submitEdit(): Promise<void> {
    const id = this.editingId();
    if (!id) return;
    const f = this.editForm();
    if (!f.code.trim() || !f.nameAr.trim()) {
      this.editError.set('الرمز والاسم بالعربية مطلوبان.');
      return;
    }
    const body: UpdateDepartmentBody = { code: f.code.trim(), nameAr: f.nameAr.trim(), nameEn: this.loadedNameEn };
    this.saving.set(true);
    this.editError.set(null);
    try {
      await firstValueFrom(this.api.update(id, body));
      this.toast.show('تم حفظ بيانات القسم.', 'success');
      this.editingId.set(null);
      this.departments.reload();
    } catch (error: unknown) {
      this.editError.set(
        error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error, { code: f.code }) : 'حدث خطأ.',
      );
    } finally {
      this.saving.set(false);
    }
  }

  // ─── manager assignment — the stamp trap ─────────────────────────────────────────────────
  // AssignDepartmentManagerHandler bumps BOTH the outgoing and incoming manager's security
  // stamp (FR-SCP-001) — one of only two places in the whole API that does. Naming or clearing
  // the SIGNED-IN user as a department's manager therefore invalidates their own access token
  // the moment the 204 lands: the next request 401s `stamp_mismatch`, which the interceptor
  // correctly treats as a hard, unexplained-looking sign-out. Warn before submitting; after a
  // self-affecting 204, sign out deliberately instead of waiting for a stray request to do it.
  protected readonly managerPickerId = signal<string | null>(null);
  protected readonly selectedManagerId = signal<string>('');
  protected readonly assigningManager = signal(false);
  protected readonly managerError = signal<string | null>(null);

  protected readonly managerCandidates = httpResource<readonly import('../models/department.model').EmployeeRef[]>(
    () => (this.managerPickerId() ? '/api/departments/manager-candidates' : undefined),
  );

  protected readonly managerOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'بدون مدير' },
    ...(this.managerCandidates.value() ?? []).map((c) => ({ value: c.id, label: `${c.name} (${c.employeeNumber})` })),
  ]);

  protected openManagerPicker(dept: DepartmentSummary): void {
    this.managerPickerId.set(dept.id);
    this.selectedManagerId.set(dept.managerId ?? '');
    this.managerError.set(null);
    this.editingId.set(null);
  }

  /** Whether submitting the current picker selection would bump the SIGNED-IN user's own
   * security stamp — either because they are the outgoing manager being replaced/cleared, or
   * because they are the incoming manager being assigned. */
  protected readonly managerChangeAffectsSelf = computed(() => {
    const deptId = this.managerPickerId();
    if (!deptId) return false;
    const dept = this.items().find((d) => d.id === deptId);
    const self = this.permissions.employeeId();
    if (!self) return false;
    const outgoing = dept?.managerId ?? null;
    const incoming = this.selectedManagerId() || null;
    return outgoing === self || incoming === self;
  });

  protected async submitManager(): Promise<void> {
    const id = this.managerPickerId();
    if (!id) return;
    const affectsSelf = this.managerChangeAffectsSelf();
    const managerId = this.selectedManagerId() || null;
    this.assigningManager.set(true);
    this.managerError.set(null);
    try {
      await firstValueFrom(this.api.assignManager(id, managerId));
      this.managerPickerId.set(null);
      if (affectsSelf) {
        // Deliberate, immediate sign-out — see the class-level note above. `revoke()` tolerates
        // the server call itself failing (the token may already be stale), always clearing local
        // state; the notice survives the navigation via `core/auth/sign-out-notice`, not a toast
        // (no `<ams-toast/>` is mounted on `/login`) or router state (lost on a hard navigation).
        writeSignOutNotice('department-manager-self-assign');
        await firstValueFrom(this.authService.revoke());
        this.scopeStore.reset();
        this.referenceStore.invalidateAll();
        await this.router.navigateByUrl('/login');
        return;
      }
      this.toast.show('تم تحديث مدير القسم.', 'success');
      this.departments.reload();
    } catch (error: unknown) {
      this.managerError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.assigningManager.set(false);
    }
  }

  // ─── active toggle ────────────────────────────────────────────────────────────────────────
  protected readonly togglingActiveId = signal<string | null>(null);

  protected async toggleActive(dept: DepartmentSummary): Promise<void> {
    this.togglingActiveId.set(dept.id);
    try {
      await firstValueFrom(this.api.setActive(dept.id, !dept.isActive));
      this.toast.show(dept.isActive ? 'تم إلغاء تفعيل القسم.' : 'تم تفعيل القسم.', 'success');
      this.departments.reload();
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.togglingActiveId.set(null);
    }
  }
}
