import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { writeSignOutNotice } from '@core/auth/sign-out-notice';
import { errorCode } from '@core/errors/api-error';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { HrPermissions } from '@core/permissions/permissions';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { checkedOf } from '@util/dom';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsIcon } from '@ui/icon/icon';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPageHeader } from '@ui/page-header/page-header';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import type {
  CreateDepartmentBody,
  DepartmentSummary,
  UpdateDepartmentBody,
} from '../models/department.model';
import { DepartmentApiService } from '../services/department-api.service';
import { safeHttpResource } from '@util/safe-resource';

interface DepartmentFormModel {
  code: string;
  nameAr: string;
}

const EMPTY_FORM: DepartmentFormModel = { code: '', nameAr: '' };

/** What is wrong, beside the field it is about; `form` is about no field and stands at the form's end. */
type FormErrors = Partial<Record<keyof DepartmentFormModel | 'managerId' | 'form', string>>;
/** The refusals of the API that are about one field (`DepartmentErrors.cs`); a validation failure names its own. */
const REFUSED_FIELD: Readonly<Record<string, keyof FormErrors | undefined>> = {
  'Department.CodeTaken': 'code',
  'Department.ManagerNotActive': 'managerId',
};
const FIELD_PATHS = { code: 'Code', nameAr: 'NameAr', managerId: 'ManagerId' } as const;

const missing = (f: DepartmentFormModel): FormErrors => ({
  ...(f.code.trim() ? {} : { code: 'الرمز مطلوب.' }),
  ...(f.nameAr.trim() ? {} : { nameAr: 'الاسم بالعربية مطلوب.' }),
});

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
  imports: [AmsQuickCreate, AmsButton, AmsCard, AmsDialog, AmsEmpty, AmsField, AmsIcon, AmsLoadError, AmsLoading, AmsOpener, AmsPageFrame, AmsPageHeader, AmsPill],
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
  protected readonly checkedOf = checkedOf;

  protected readonly includeInactive = signal(false);
  protected readonly departments = safeHttpResource<readonly DepartmentSummary[]>(() => ({
    url: '/api/departments',
    params: { includeInactive: this.includeInactive() },
  }));
  protected readonly items = computed(() => this.departments.value() ?? []);
  /** What the server said about a failed read, when it said something; null = our own sentence and hint. */
  protected readonly loadRefusal = computed(() => {
    const error = this.departments.error();
    return error instanceof HttpErrorResponse && this.errorDisplay.problemOf(error) ? this.errorDisplay.messageFor(error) : null;
  });

  /** A refusal in the words of the server, beside the field it is about. */
  private refusal(error: unknown, code = ''): FormErrors {
    if (!(error instanceof HttpErrorResponse)) return { form: 'حدث خطأ.' };
    const field = REFUSED_FIELD[errorCode(error) ?? ''];
    if (field) return { [field]: this.errorDisplay.messageFor(error, { code }) };
    const about = Object.entries(FIELD_PATHS).flatMap(([key, path]) => {
      const said = this.errorDisplay.fieldError(error, path);
      return said ? [[key, said]] : [];
    });
    return about.length ? Object.fromEntries(about) : { form: this.errorDisplay.refusalFor(error) };
  }

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly showCreateForm = signal(false);
  protected readonly createForm = signal<DepartmentFormModel>(EMPTY_FORM);
  protected readonly creating = signal(false);
  protected readonly createErrors = signal<FormErrors>({});

  protected updateCreateField<K extends keyof DepartmentFormModel>(key: K, value: DepartmentFormModel[K]): void {
    this.createForm.set({ ...this.createForm(), [key]: value });
    this.createErrors.update((e) => ({ ...e, [key]: undefined }));
  }

  protected async submitCreate(): Promise<void> {
    const f = this.createForm();
    const wrong = missing(f);
    this.createErrors.set(wrong);
    if (Object.keys(wrong).length) return;
    const body: CreateDepartmentBody = { code: f.code.trim(), nameAr: f.nameAr.trim() };
    this.creating.set(true);
    try {
      await firstValueFrom(this.api.create(body));
      this.toast.show('تم إنشاء القسم.', 'success');
      this.showCreateForm.set(false);
      this.createForm.set(EMPTY_FORM);
      this.departments.reload();
    } catch (error: unknown) {
      this.createErrors.set(this.refusal(error, f.code));
    } finally {
      this.creating.set(false);
    }
  }

  // ─── edit (code/nameAr) ───────────────────────────────────────────────────────────────────
  protected readonly editingId = signal<string | null>(null);
  protected readonly editForm = signal<DepartmentFormModel>(EMPTY_FORM);
  protected readonly saving = signal(false);
  protected readonly editErrors = signal<FormErrors>({});

  protected openEdit(dept: DepartmentSummary): void {
    this.editingId.set(dept.id);
    this.editForm.set({ code: dept.code, nameAr: dept.nameAr });
    this.editErrors.set({});
    // Editing and manager assignment are two windows - only one open at a time.
    this.managerPickerId.set(null);
  }

  protected updateEditField<K extends keyof DepartmentFormModel>(key: K, value: DepartmentFormModel[K]): void {
    this.editForm.set({ ...this.editForm(), [key]: value });
    this.editErrors.update((e) => ({ ...e, [key]: undefined }));
  }

  protected async submitEdit(): Promise<void> {
    const id = this.editingId();
    if (!id) return;
    const f = this.editForm();
    const wrong = missing(f);
    this.editErrors.set(wrong);
    if (Object.keys(wrong).length) return;
    const body: UpdateDepartmentBody = { code: f.code.trim(), nameAr: f.nameAr.trim() };
    this.saving.set(true);
    try {
      await firstValueFrom(this.api.update(id, body));
      this.toast.show('تم حفظ بيانات القسم.', 'success');
      this.editingId.set(null);
      this.departments.reload();
    } catch (error: unknown) {
      this.editErrors.set(this.refusal(error, f.code));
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
  /** The select says null for «بدون مدير». */
  protected pickManager(id: string | null): void {
    this.selectedManagerId.set(id ?? '');
    this.managerErrors.set({});
  }
  protected readonly assigningManager = signal(false);
  protected readonly managerErrors = signal<FormErrors>({});

  protected readonly managerCandidates = safeHttpResource<readonly import('../models/department.model').EmployeeRef[]>(
    () => (this.managerPickerId() ? '/api/departments/manager-candidates' : undefined),
  );

  /** The candidates are read: only then is there a choice to save. A failed read leaves «بدون مدير» alone, and saving that
   * would remove the department's manager by accident. */
  protected readonly candidatesReady = computed(
    () => !this.managerCandidates.isLoading() && !this.managerCandidates.error() && this.managerCandidates.value() !== undefined,
  );

  /** Why the candidates are not there: the server's own sentence when it sent one. */
  protected readonly candidatesError = computed(() => {
    const error = this.managerCandidates.error();
    if (!error) return null;
    return error instanceof HttpErrorResponse && this.errorDisplay.problemOf(error)
      ? this.errorDisplay.messageFor(error)
      : 'تعذّر تحميل قائمة المرشحين.';
  });

  /** «بدون مدير», the current manager when the candidates do not list them (so the window never opens on «بدون مدير» for a
   * department that has one), then the candidates. */
  protected readonly managerOptions = computed<readonly FieldOption[]>(() => {
    const candidates = this.managerCandidates.value() ?? [];
    const dept = this.items().find((d) => d.id === this.managerPickerId());
    const current =
      dept?.managerId && dept.managerName && !candidates.some((c) => c.id === dept.managerId)
        ? [{ value: dept.managerId, label: dept.managerName }]
        : [];
    return [
      { value: '', label: 'بدون مدير' },
      ...current,
      ...candidates.map((c) => ({ value: c.id, label: `${c.name} (${c.employeeNumber})` })),
    ];
  });

  protected readonly managerDeptName = computed(() => this.items().find((d) => d.id === this.managerPickerId())?.nameAr ?? null);

  protected openManagerPicker(dept: DepartmentSummary): void {
    this.managerPickerId.set(dept.id);
    this.selectedManagerId.set(dept.managerId ?? '');
    this.managerErrors.set({});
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
    if (!id || !this.candidatesReady()) return;
    const affectsSelf = this.managerChangeAffectsSelf();
    const managerId = this.selectedManagerId() || null;
    this.assigningManager.set(true);
    this.managerErrors.set({});
    try {
      await firstValueFrom(this.api.assignManager(id, managerId));
      this.managerPickerId.set(null);
      if (affectsSelf) {
        // Deliberate, immediate sign-out — see the class-level note above. `logout()` tolerates
        // the server call itself failing (the token may already be stale), always clearing local
        // state; the notice survives the navigation via `core/auth/sign-out-notice`, not a toast
        // (no `<ams-toast/>` is mounted on `/login`) or router state (lost on a hard navigation).
        writeSignOutNotice('department-manager-self-assign');
        await firstValueFrom(this.authService.logout());
        this.scopeStore.reset();
        this.referenceStore.invalidateAll();
        await this.router.navigateByUrl('/login');
        return;
      }
      this.toast.show('تم تحديث مدير القسم.', 'success');
      this.departments.reload();
    } catch (error: unknown) {
      this.managerErrors.set(this.refusal(error));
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
