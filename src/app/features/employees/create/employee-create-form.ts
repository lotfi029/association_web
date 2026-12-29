import { HttpErrorResponse } from '@angular/common/http';
import { afterNextRender, Component, computed, ElementRef, inject, Injector, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { errorCode } from '@core/errors/api-error';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { mayBeMade, noAnswer } from '@core/errors/lost-answer';
import { formatDateOnly, todayCairo } from '@util/date';
import { normalizeNationalId, parseNationalId } from '@util/national-id';
import { ToastBus } from '@util/toast-bus';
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

type FieldErrors = Partial<Record<keyof CreateFormModel, string>>;

/** The fields that show only after «المزيد من التفاصيل». */
const MORE: ReadonlySet<string> = new Set<keyof CreateFormModel>(['email', 'phoneNumber', 'address', 'notes']);

/** The refusals that are about one field. */
const FIELD_OF_CODE: ReadonlyMap<string, keyof CreateFormModel> = new Map([
  ['Employee.NationalIdTaken', 'nationalId'],
  ['Employee.NationalIdInvalidFormat', 'nationalId'],
  ['Employee.EmailTaken', 'email'],
]);

/**
 * The fields of «موظف جديد» (association_docs#176), hosted in the list's `ams-quick-create`, which owns the buttons and calls
 * `submit()`. Gated on `HR.Employees.Create`; the departments come from the lookup (`HR.Employees.View`). The API gives the
 * employee number and takes the birth date from the national number, so neither is asked for.
 */
@Component({
  selector: 'app-employee-create-form',
  imports: [AmsField],
  templateUrl: './employee-create-form.html',
  styleUrl: './employee-create-form.scss',
})
export class EmployeeCreateForm {
  private readonly api = inject(EmployeeApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);

  /** FW: the window's quick view - the required fields only; email, phone, address and notes come with «المزيد». */
  readonly compact = input(false);
  /** Saved: the new person's id. */
  readonly created = output<string>();
  /** No answer came, so the person may be there already: the list is to be read again. */
  readonly unsure = output<void>();

  protected readonly departments = safeHttpResource<readonly DepartmentSummary[]>(() => '/api/departments/lookup');
  protected readonly departmentOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'اختر القسم' },
    ...(this.departments.value() ?? []).filter((d) => d.isActive).map((d) => ({ value: d.id, label: d.nameAr })),
  ]);

  private readonly blank: CreateFormModel = {
    firstNameAr: '',
    lastNameAr: '',
    nationalId: '',
    departmentId: '',
    hireDate: todayCairo(),
    email: '',
    phoneNumber: '',
    address: '',
    notes: '',
  };
  protected readonly form = signal(this.blank);
  /** Something was typed, so the window asks before it drops it. */
  readonly dirty = computed(() => (Object.keys(this.blank) as (keyof CreateFormModel)[]).some((k) => this.form()[k] !== this.blank[k]));

  /** The birth date in the number, or what is wrong with a number that has all its digits. */
  protected readonly birthNote = computed(() => {
    const { parts, error } = parseNationalId(this.form().nationalId, todayCairo());
    if (parts) return `تاريخ الميلاد ${formatDateOnly(parts.dateOfBirth)}`;
    const digits = normalizeNationalId(this.form().nationalId)?.length ?? 0;
    return (digits >= 14 && error) || '14 رقمًا، ومنه يُؤخذ تاريخ الميلاد';
  });

  readonly submitting = signal(false);
  /** What is wrong with each field, shown beside it until that field is edited. */
  protected readonly errors = signal<FieldErrors>({});
  /** What was refused and shows beside no field here. */
  protected readonly formError = signal<string | null>(null);

  protected set(key: keyof CreateFormModel, value: string | null): void {
    this.form.update((f) => ({ ...f, [key]: value ?? '' }));
    this.errors.update((e) => ({ ...e, [key]: undefined }));
  }

  private validate(f: CreateFormModel): FieldErrors {
    const national = parseNationalId(f.nationalId, todayCairo());
    const allDigits = normalizeNationalId(f.nationalId)?.length === 14;
    return {
      ...(f.firstNameAr.trim() ? {} : { firstNameAr: 'اكتب الاسم الأول.' }),
      ...(f.lastNameAr.trim() ? {} : { lastNameAr: 'اكتب اسم العائلة.' }),
      ...(national.parts ? {} : { nationalId: (allDigits && national.error) || 'الرقم القومي 14 رقمًا، ويبدأ بتاريخ ميلاد صحيح.' }),
      ...(f.departmentId ? {} : { departmentId: 'اختر القسم.' }),
      ...(f.hireDate ? {} : { hireDate: 'اكتب تاريخ التعيين يوم/شهر/سنة.' }),
      ...(!f.email.trim() || /^\S+@\S+\.\S+$/.test(f.email.trim()) ? {} : { email: 'البريد الإلكتروني غير صحيح.' }),
    };
  }

  /** Shows what is wrong, and gives the first wrong field the focus. */
  private refuse(errors: FieldErrors): void {
    this.errors.set(errors);
    afterNextRender(
      () => {
        const fields = [...this.host.querySelectorAll('.ams-fgroup')];
        const first = fields.find((f) => f.querySelector('[data-field-error]'));
        first?.querySelector<HTMLElement>('input, select, textarea')?.focus();
      },
      { injector: this.injector },
    );
  }

  async submit(): Promise<void> {
    if (this.submitting()) return;
    this.formError.set(null);
    const f = this.form();
    const wrong = this.validate(f);
    if (Object.keys(wrong).length) {
      this.refuse(wrong);
      return;
    }

    const orNull = (text: string): string | null => text.trim() || null;
    const body: CreateEmployeeRequest = {
      firstNameAr: f.firstNameAr.trim(),
      lastNameAr: f.lastNameAr.trim(),
      // The API takes 0-9 only; the number may be typed in Arabic digits.
      nationalId: normalizeNationalId(f.nationalId)!,
      departmentId: f.departmentId,
      hireDate: f.hireDate,
      notes: orNull(f.notes),
      email: orNull(f.email),
      phoneNumber: orNull(f.phoneNumber),
      dateOfBirth: null,
      address: orNull(f.address),
    };

    this.submitting.set(true);
    try {
      const { id } = await firstValueFrom(this.api.create(body));
      this.toast.show('أُضيف الموظف.', 'success');
      this.created.emit(id);
    } catch (error: unknown) {
      this.showRefusal(error);
    } finally {
      this.submitting.set(false);
    }
  }

  /** The server's own sentences: each beside the field it is about, and those without a field in the window under them all. */
  private showRefusal(error: unknown): void {
    if (noAnswer(error)) {
      this.refuse({});
      this.formError.set(mayBeMade('ملف الموظف', 'قائمة الموظفين'));
      this.unsure.emit();
      return;
    }
    if (!(error instanceof HttpErrorResponse)) {
      this.formError.set('حدث خطأ غير متوقع.');
      return;
    }
    const about: FieldErrors = {};
    const others: string[] = [];
    const say = (key: string, sentences: readonly string[]): void => {
      if (key in this.blank && !(this.compact() && MORE.has(key))) about[key as keyof CreateFormModel] = [...new Set(sentences)].join(' ');
      else others.push(...sentences);
    };
    const field = FIELD_OF_CODE.get(errorCode(error) ?? '');
    if (field) say(field, [this.errorDisplay.messageFor(error)]);
    // The API names a field as its own property: `FirstNameAr`.
    for (const [path, sentences] of Object.entries(this.errorDisplay.problemOf(error)?.errors ?? {})) {
      if (sentences.length) say(path.charAt(0).toLowerCase() + path.slice(1), sentences);
    }
    this.refuse(about);
    if (others.length) this.formError.set([...new Set(others)].join(' '));
    else if (!Object.keys(about).length) this.formError.set(this.errorDisplay.refusalFor(error));
  }
}
