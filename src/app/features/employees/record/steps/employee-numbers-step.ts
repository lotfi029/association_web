import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { formatDateOnly, todayCairo } from '@util/date';
import { normalizeNationalId, parseNationalId } from '@util/national-id';
import { AmsField } from '@ui/field/field';
import { EmployeeApiService } from '../../services/employee-api.service';
import { EmployeeStep } from './employee-step';

/** The employee number and the national number, corrected on their own (`HR.Employees.UpdateIdentity`). */
@Component({
  selector: 'app-employee-numbers-step',
  imports: [AmsField],
  template: `
    <p class="step-warn" role="note">هذان الرقمان يظهران في كل المستندات القديمة والجديدة. غيّرهما لتصحيح خطأ فقط.</p>
    <ams-field label="الرقم الوظيفي" [value]="employeeNumber()" (valueChange)="employeeNumber.set($event)" data-testid="emp-number" />
    <div class="step-field">
      <ams-field label="الرقم القومي" [value]="nationalId()" (valueChange)="nationalId.set($event)" data-testid="emp-national-id" />
      <p class="step-note" role="status" data-testid="emp-birth-note">{{ birthNote() }}</p>
    </div>
  `,
  styleUrl: './employee-step.scss',
  providers: [{ provide: EmployeeStep, useExisting: EmployeeNumbersStep }],
})
export class EmployeeNumbersStep extends EmployeeStep {
  private readonly api = inject(EmployeeApiService);
  readonly saveLabel = signal('حفظ الأرقام');
  protected readonly employeeNumber = linkedSignal(() => this.person().employeeNumber);
  protected readonly nationalId = linkedSignal(() => this.person().nationalId);

  /** What the API does with the birth date: it follows the number, unless it was written by hand. */
  protected readonly birthNote = computed(() => {
    const p = this.person();
    const typed = parseNationalId(this.nationalId(), todayCairo()).parts;
    if (!typed) return '14 رقمًا';
    const written = p.dateOfBirth && parseNationalId(p.nationalId, todayCairo()).parts?.dateOfBirth !== p.dateOfBirth;
    return written ? `تاريخ الميلاد يبقى ${formatDateOnly(p.dateOfBirth)}، لأنه كُتب في الملف باليد.` : `تاريخ الميلاد يصبح ${formatDateOnly(typed.dateOfBirth)}`;
  });

  save(): void {
    const p = this.person();
    const employeeNumber = this.employeeNumber().trim();
    // An unchanged number goes back as it is stored: the API checks the shape of a changed one only.
    const nationalId = this.nationalId() === p.nationalId ? p.nationalId : (normalizeNationalId(this.nationalId()) ?? '');
    if (!employeeNumber || !nationalId) {
      this.error.set('اكتب الرقم الوظيفي والرقم القومي.');
      return;
    }
    void this.send(this.api.updateIdentity(p.id, { employeeNumber, nationalId }), 'حُفظت الأرقام.');
  }
}
