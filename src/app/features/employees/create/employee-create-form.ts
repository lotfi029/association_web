import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { SettingsPermissions } from '@core/permissions/permissions';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsField } from '@ui/field/field';
import { DepartmentSummary, JobTitleSummary, ContractTypeSummary, CreateEmployeeRequest } from '../models/employee.model';
import { EmployeeApiService } from '../services/employee-api.service';
import { safeHttpResource } from '@util/safe-resource';

interface CreateFormModel {
  firstNameAr: string;
  lastNameAr: string;
  nationalId: string;
  jobTitleId: string;
  departmentId: string;
  contractTypeId: string;
  hireDate: string;
  email: string;
  phoneNumber: string;
  address: string;
  notes: string;
}

/**
 * G6's create-employee form, gated on `HR.Employees.Create`. Per decision 1, built as though HR
 * will eventually get access to the two dropdowns this needs (`GET /api/job-titles`,
 * `GET /api/contract-types`) — both are gated on `Settings.View` today, which HR does not hold
 * (only Admin does). Rather than silently showing empty dropdowns, a 403 here renders a legible,
 * specific message so an HR user understands *why* the form can't be used, not just that it's
 * broken. Verified end-to-end as Admin only, per the plan's own instruction.
 *
 * H3: now that `/lookups` exists, the message below links there — it only resolves for a user
 * who actually holds `Settings.View` (the route itself is guarded on the same permission an HR
 * user lacks); for HR the link 403s exactly like the dropdowns just did, which is correct and
 * consistent, not a dead end pretending to be a fix.
 */
@Component({
  selector: 'app-employee-create-form',
  imports: [AmsButton, AmsField, RouterLink],
  templateUrl: './employee-create-form.html',
  styleUrl: './employee-create-form.scss',
})
export class EmployeeCreateForm {
  private readonly api = inject(EmployeeApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  /** FW: hosted in the create window - the window owns the buttons (it calls \`submit()\`). */
  readonly embedded = input(false);
  /** FW: the window's quick view - the required fields only; email, phone, address and notes come with «المزيد». */
  readonly compact = input(false);
  readonly created = output<void>();
  readonly cancelled = output<void>();

  protected readonly departments = safeHttpResource<readonly DepartmentSummary[]>(() => '/api/departments/lookup');
  /** D3 (R2, zero 403): the two `Settings.View` lookups are only requested by a caller holding it; without it the
   * form shows its notice straight away instead of letting the calls 403 first. */
  private readonly canReadLookups = inject(PermissionService).has(SettingsPermissions.View);
  protected readonly jobTitles = safeHttpResource<readonly JobTitleSummary[]>(() => (this.canReadLookups ? '/api/job-titles' : undefined));
  protected readonly contractTypes = safeHttpResource<readonly ContractTypeSummary[]>(() => (this.canReadLookups ? '/api/contract-types' : undefined));

  protected readonly lookupsFailed = computed(
    () => !this.canReadLookups || !!this.jobTitles.error() || !!this.contractTypes.error(),
  );

  protected readonly form = signal<CreateFormModel>({
    firstNameAr: '',
    lastNameAr: '',
    nationalId: '',
    jobTitleId: '',
    departmentId: '',
    contractTypeId: '',
    hireDate: todayCairo(),
    email: '',
    phoneNumber: '',
    address: '',
    notes: '',
  });

  readonly submitting = signal(false);
  protected readonly formError = signal<string | null>(null);

  protected updateField<K extends keyof CreateFormModel>(key: K, value: CreateFormModel[K]): void {
    this.form.set({ ...this.form(), [key]: value });
  }

  private validate(f: CreateFormModel): string | null {
    if (!f.firstNameAr.trim() || !f.lastNameAr.trim()) return 'الاسم بالعربية مطلوب.';
    if (!f.nationalId.trim()) return 'الرقم القومي مطلوب.';
    if (!f.jobTitleId) return 'المسمى الوظيفي مطلوب.';
    if (!f.departmentId) return 'القسم مطلوب.';
    if (!f.contractTypeId) return 'نوع التعاقد مطلوب.';
    if (!f.hireDate) return 'تاريخ التعيين مطلوب.';
    return null;
  }

  async submit(): Promise<void> {
    const f = this.form();
    const clientError = this.validate(f);
    if (clientError) {
      this.formError.set(clientError);
      return;
    }

    const body: CreateEmployeeRequest = {
      firstNameAr: f.firstNameAr,
      lastNameAr: f.lastNameAr,
      nationalId: f.nationalId,
      jobTitleId: Number(f.jobTitleId),
      departmentId: f.departmentId,
      contractTypeId: Number(f.contractTypeId),
      hireDate: f.hireDate,
      notes: f.notes || null,
      email: f.email || null,
      phoneNumber: f.phoneNumber || null,
      dateOfBirth: null,
      address: f.address || null,
    };

    this.submitting.set(true);
    this.formError.set(null);
    try {
      await firstValueFrom(this.api.create(body));
      this.toast.show('تم إنشاء الموظف.', 'success');
      this.created.emit();
    } catch (error: unknown) {
      this.formError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ غير متوقع.');
    } finally {
      this.submitting.set(false);
    }
  }
}
