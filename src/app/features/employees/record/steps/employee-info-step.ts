import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { AmsField, type FieldOption } from '@ui/field/field';
import { safeHttpResource } from '@util/safe-resource';
import type { DepartmentSummary } from '../../models/employee.model';
import { EmployeeApiService } from '../../services/employee-api.service';
import { EmployeeStep } from './employee-step';

/** «تعديل البيانات»: every fact of the file but the two numbers and the status. */
@Component({
  selector: 'app-employee-info-step',
  imports: [AmsField],
  template: `
    <div class="step-form">
      <ams-field label="الاسم الأول" [value]="form().firstNameAr" (valueChange)="set('firstNameAr', $event)" />
      <ams-field label="اسم العائلة" [value]="form().lastNameAr" (valueChange)="set('lastNameAr', $event)" />
      <ams-field label="القسم" kind="select" [options]="departmentOptions()" [value]="form().departmentId" (valueChange)="set('departmentId', $event)" />
      <ams-field label="تاريخ التعيين" kind="date" [value]="form().hireDate" (valueChange)="set('hireDate', $event)" />
      <ams-field class="step-form__alone" label="تاريخ الميلاد" kind="date" startView="year" [value]="form().dateOfBirth" (valueChange)="setBirth($event)" (textCleared)="birthEmptied.set(true)" />
      <ams-field label="البريد الإلكتروني" kind="email" [hint]="person().hasSystemAccess ? 'يسجّل به الدخول' : ''" [value]="form().email" (valueChange)="set('email', $event)" data-testid="emp-email" />
      <ams-field label="الهاتف" [value]="form().phoneNumber" (valueChange)="set('phoneNumber', $event)" />
      <ams-field class="step-form__wide" label="العنوان" [value]="form().address" (valueChange)="set('address', $event)" />
      <ams-field class="step-form__wide" label="ملاحظات" kind="textarea" [value]="form().notes" (valueChange)="set('notes', $event)" />
    </div>
  `,
  styleUrl: './employee-step.scss',
  providers: [{ provide: EmployeeStep, useExisting: EmployeeInfoStep }],
})
export class EmployeeInfoStep extends EmployeeStep {
  private readonly api = inject(EmployeeApiService);
  readonly saveLabel = signal('حفظ البيانات');

  protected readonly form = linkedSignal(() => {
    const p = this.person();
    return {
      firstNameAr: p.firstNameAr,
      lastNameAr: p.lastNameAr,
      departmentId: p.departmentId,
      hireDate: p.hireDate,
      dateOfBirth: p.dateOfBirth ?? '',
      email: p.email ?? '',
      phoneNumber: p.phoneNumber ?? '',
      address: p.address ?? '',
      notes: p.notes ?? '',
    };
  });
  /** An unfinished date reads as an empty one; only text really removed clears the birth date. */
  protected readonly birthEmptied = signal(false);

  private readonly departments = safeHttpResource<readonly DepartmentSummary[]>(() => '/api/departments/lookup');
  protected readonly departmentOptions = computed<readonly FieldOption[]>(() => {
    const p = this.person();
    const all = this.departments.value();
    if (!all) return [{ value: p.departmentId, label: p.departmentNameAr }];
    return all.filter((d) => d.isActive || d.id === p.departmentId).map((d) => ({ value: d.id, label: d.nameAr }));
  });

  protected set(key: keyof ReturnType<typeof this.form>, value: string | null): void {
    this.form.update((f) => ({ ...f, [key]: value ?? '' }));
  }

  protected setBirth(value: string): void {
    this.birthEmptied.set(false);
    this.set('dateOfBirth', value);
  }

  save(): void {
    const f = this.form();
    if (!f.firstNameAr.trim() || !f.lastNameAr.trim() || !f.departmentId || !f.hireDate) {
      this.error.set('أكمل الحقول المطلوبة: الاسم الأول، اسم العائلة، القسم، تاريخ التعيين.');
      return;
    }
    if (!f.dateOfBirth && this.person().dateOfBirth && !this.birthEmptied()) {
      this.error.set('أكمل تاريخ الميلاد يوم/شهر/سنة، أو امسحه كله.');
      return;
    }
    const orNull = (text: string): string | null => text.trim() || null;
    void this.send(
      this.api.update(this.person().id, {
        firstNameAr: f.firstNameAr.trim(),
        lastNameAr: f.lastNameAr.trim(),
        departmentId: f.departmentId,
        hireDate: f.hireDate,
        dateOfBirth: f.dateOfBirth || null,
        email: orNull(f.email),
        phoneNumber: orNull(f.phoneNumber),
        address: orNull(f.address),
        notes: orNull(f.notes),
      }),
      'حُفظت البيانات.',
    );
  }
}
