import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { todayCairo } from '@util/date';
import { AmsChoiceCards, type ChoiceCard } from '@ui/choice-cards/choice-cards';
import { AmsField } from '@ui/field/field';
import { EMPLOYMENT_STATUS_LABELS_AR, NEXT_STATUSES, type EmploymentStatus } from '../../models/employee.model';
import { EmployeeApiService } from '../../services/employee-api.service';
import { EmployeeStep } from './employee-step';

const MEANINGS: Record<EmploymentStatus, string> = {
  Active: 'يعود إلى العمل. لا يعود الدخول وحده: تمنحه من جديد إن احتاج إليه.',
  Inactive: 'غائب مدة طويلة، كإجازة بلا مرتب. يمكن إعادته إلى «نشط».',
  Suspended: 'موقوف عن العمل بقرار. يمكن إعادته إلى «نشط».',
  Terminated: 'ترك العمل. نهائي: لا تتغير حالته بعدها.',
};

/** «تغيير الحالة»: only the statuses that can follow the present one, each with its meaning. */
@Component({
  selector: 'app-employee-status-step',
  imports: [AmsChoiceCards, AmsField],
  template: `
    <p class="step-now">الحالة الآن: <strong>{{ now() }}</strong></p>
    <ams-choice-cards label="الحالة الجديدة" [options]="options()" [value]="to()" (valueChange)="choose($event)" />
    @if (to() === 'Terminated') {
      <ams-field label="تاريخ انتهاء الخدمة" kind="date" [minDate]="person().hireDate" [value]="endDate()" (valueChange)="endDate.set($event)" data-testid="emp-end-date" />
    }
    @if (person().hasSystemAccess && to() && to() !== 'Active') {
      <p class="step-warn" role="status" data-testid="emp-status-effect">يُلغى دخوله فورًا، وتُغلق جلساته المفتوحة خلال دقيقة. أدواره تبقى محفوظة.</p>
    }
  `,
  styleUrl: './employee-step.scss',
  providers: [{ provide: EmployeeStep, useExisting: EmployeeStatusStep }],
})
export class EmployeeStatusStep extends EmployeeStep {
  private readonly api = inject(EmployeeApiService);
  private readonly status = computed(() => this.person().employmentStatus as EmploymentStatus);
  protected readonly now = computed(() => EMPLOYMENT_STATUS_LABELS_AR[this.status()]);
  protected readonly options = computed<readonly ChoiceCard<EmploymentStatus>[]>(() =>
    NEXT_STATUSES[this.status()].map((s) => ({ value: s, label: EMPLOYMENT_STATUS_LABELS_AR[s], description: MEANINGS[s] })),
  );
  protected readonly to = linkedSignal<EmploymentStatus, EmploymentStatus | ''>({ source: this.status, computation: () => '' });
  protected readonly endDate = signal(todayCairo());

  readonly saveLabel = computed(() => (this.to() === 'Terminated' ? 'إنهاء الخدمة' : 'حفظ الحالة'));
  override readonly danger = computed(() => this.to() === 'Terminated');

  protected choose(status: EmploymentStatus | ''): void {
    this.error.set(null);
    this.to.set(status);
  }

  save(): void {
    const to = this.to();
    if (!to) {
      this.error.set('اختر الحالة الجديدة.');
      return;
    }
    const ends = to === 'Terminated';
    if (ends && !this.endDate()) {
      this.error.set('اكتب تاريخ انتهاء الخدمة، ولا يسبق تاريخ التعيين.');
      return;
    }
    void this.send(this.api.changeStatus(this.person().id, to, ends ? this.endDate() : null), `أصبحت الحالة «${EMPLOYMENT_STATUS_LABELS_AR[to]}».`);
  }
}
