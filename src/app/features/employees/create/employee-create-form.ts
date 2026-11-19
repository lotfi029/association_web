import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsField, FieldOption } from '@ui/field/field';
import { DepartmentSummary, CreateEmployeeRequest } from '../models/employee.model';
import { EmployeeApiService } from '../services/employee-api.service';
import { safeHttpResource } from '@util/safe-resource';

interface CreateFormModel {
  firstNameAr: string;
  lastNameAr: string;
  nationalId: string;
  departmentId: string;
  hireDate: string;
  email: string;
  phoneNumber: string;
  address: string;
  notes: string;
}

/**
 * G6's create-employee form, gated on `HR.Employees.Create`. HR-REDESIGN: job title and contract type are gone, so the
 * form needs only the departments lookup (`HR.Employees.View`) and an HR user can create employees again.
 */
@Component({
  selector: 'app-employee-create-form',
  imports: [AmsButton, AmsField],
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
  protected readonly departmentOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'اختر القسم' },
    ...(this.departments.value() ?? []).filter((d) => d.isActive).map((d) => ({ value: d.id, label: d.nameAr })),
  ]);

  protected readonly form = signal<CreateFormModel>({
    firstNameAr: '',
    lastNameAr: '',
    nationalId: '',
    departmentId: '',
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
    if (!f.departmentId) return 'القسم مطلوب.';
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
      departmentId: f.departmentId,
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
