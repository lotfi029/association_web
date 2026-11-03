import { HttpErrorResponse } from '@angular/common/http';
import { TERMS } from '@core/terms/terms';
import { Component, computed, effect, inject, input, model, output, signal, untracked, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import type { BeneficiarySummary } from '@data/beneficiaries/models/beneficiary.model';
import { AmsFormWizard, AmsWizardStep, type WizardErrorTarget, type WizardErrors, type WizardStep } from '@ui/form-wizard/form-wizard';
import { ToastBus } from '@util/toast-bus';
import { familyErrorCode } from '../family-errors';
import { FamilyInfoForm } from '../family/family-info-form';
import { useFamilyInfoLookups } from '../family/family-info-lookups';
import { emptyFamilyInfo, familyInfoErrors, familyInfoOf, toFamilyRequest, type FamilyInfoDraft } from '../family/family-info-model';

const STEPS: readonly WizardStep[] = [
  { key: 'family', title: TERMS.householdData },
  { key: 'address', title: 'العنوان', optional: true },
  { key: 'review', title: 'المراجعة', review: true },
];

const ERROR_MAP: Readonly<Record<string, WizardErrorTarget>> = {
  'Family.AddressChainInvalid': { step: 'address', field: 'governorateId' },
  'Family.AddressInactive': { step: 'address', field: 'governorateId' },
  'Family.AddressNotFound': { step: 'address', field: 'governorateId' },
  'Beneficiary.CaseTypeNotFound': { step: 'family', field: 'caseTypeIds' },
  'Beneficiary.PriorityNotFound': { step: 'family', field: 'priorityId' },
  'Beneficiary.IncomeStatusNotFound': { step: 'family', field: 'incomeStatusId' },
  'Family.IncomeNegative': { step: 'family', field: 'monthlyIncome' },
};

/**
 * RD2 (R5.3, M6 edit): «تعديل بيانات المستفيد» - بيانات المستفيد · العنوان · المراجعة, «حفظ الآن» from any step. The same
 * fields (`FamilyInfoForm`, split into its two parts) and the same `PUT /api/families/{id}` as the old drawer's edit.
 */
@Component({
  selector: 'app-family-info-wizard',
  imports: [AmsFormWizard, AmsWizardStep, FamilyInfoForm],
  template: `
    <ams-form-wizard
      #wz
      [(open)]="open"
      mode="edit"
      [title]="T.editHousehold"
      [subtitle]="family()?.nameAr ?? null"
      [steps]="steps"
      [validate]="validate"
      [errorMap]="errorMap"
      [busy]="busy()"
      [dirty]="dirty()"
      testId="family-info-wizard"
      (saved)="save()"
    >
      <ng-template amsWizardStep="family">
        <app-family-info-form [(draft)]="draft" part="data" [held]="held()" [showErrors]="tried()" [incomeFromLines]="incomeFromLines()" />
      </ng-template>
      <ng-template amsWizardStep="address">
        <app-family-info-form [(draft)]="draft" part="address" [held]="held()" [showErrors]="tried()" [heldAddress]="heldAddress()" [heldAddressNames]="heldAddressNames()" testId="family-info-address" />
      </ng-template>
      <ng-template amsWizardStep="review">
        <dl class="review-dl">
          <dt>{{ T.householdName }}</dt>
          <dd>{{ draft().nameAr || '—' }}</dd>
          <dt>نوع الحالة</dt>
          <dd>{{ caseTypeText() }}</dd>
          <dt>الأولوية</dt>
          <dd>{{ priorityText() }}</dd>
          <dt>الهاتف</dt>
          <dd><span dir="ltr">{{ draft().phone || '—' }}</span></dd>
          <dt>تفاصيل العنوان</dt>
          <dd>{{ draft().address || '—' }}</dd>
          <dt>عدد الأفراد المعلن</dt>
          <dd>{{ draft().declaredHouseholdSize ?? '—' }}</dd>
        </dl>
      </ng-template>
    </ams-form-wizard>
  `,
  styleUrl: '../family-shared.scss',
})
export class FamilyInfoWizard {
  protected readonly T = TERMS;
  private readonly api = inject(BeneficiariesApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly lookups = useFamilyInfoLookups();
  private readonly wizard = viewChild<AmsFormWizard>('wz');

  readonly open = model(false);
  readonly family = input<BeneficiarySummary | null>(null);
  readonly saved = output<void>();

  protected readonly steps = STEPS;
  protected readonly errorMap = ERROR_MAP;
  protected readonly draft = signal<FamilyInfoDraft>(emptyFamilyInfo());
  private initial = '';
  protected readonly tried = signal(false);
  protected readonly busy = signal(false);
  protected readonly dirty = computed(() => JSON.stringify(this.draft()) !== this.initial);

  protected readonly held = computed(() => {
    const d = this.family();
    return { caseTypeIds: d?.caseTypes.map((c) => c.id) ?? [], priorityId: d?.priority?.id ?? null, incomeStatusId: d?.incomeStatus?.id ?? null };
  });
  protected readonly heldAddress = computed(() => {
    const a = this.family()?.standardAddress;
    return a ? { governorateId: a.governorateId ?? '', centerId: a.centerId ?? '', villageId: a.villageId ?? '', detail: a.detail ?? '' } : null;
  });
  protected readonly heldAddressNames = computed(() => {
    const a = this.family()?.standardAddress;
    return a ? { governorate: a.governorateAr, center: a.centerAr, village: a.villageAr } : null;
  });
  /** FC-FIX-2 (W-M5, D4): with income lines the monthly income is their total - shown, not typed. */
  protected readonly incomeFromLines = computed(() => {
    const total = this.family()?.totals?.totalIncome ?? 0;
    return total > 0 ? money(total) : null;
  });
  protected readonly caseTypeText = computed(() => {
    const names = new Map((this.lookups.caseTypes.value() ?? []).map((c) => [c.id, c.nameAr]));
    return this.draft().caseTypeIds.map((id) => names.get(id) ?? '—').join('، ') || '—';
  });
  protected readonly priorityText = computed(() => {
    const id = this.draft().priorityId;
    return (id && (this.lookups.priorities.value() ?? []).find((p) => p.id === id)?.nameAr) || '—';
  });

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        const d = this.family();
        const draft = d ? familyInfoOf(d) : emptyFamilyInfo();
        this.draft.set(draft);
        this.initial = JSON.stringify(draft);
        this.tried.set(false);
      });
    });
  }

  protected readonly validate = (key: string): WizardErrors => {
    const all = familyInfoErrors(this.draft());
    const errs = key === 'family' ? (all as Record<string, string>) : {};
    if (Object.keys(errs).length) this.tried.set(true);
    return errs;
  };

  protected async save(): Promise<void> {
    const id = this.family()?.id;
    if (!id) return;
    this.busy.set(true);
    try {
      await firstValueFrom(this.api.update(id, toFamilyRequest(this.draft())));
      this.toast.show('تم الحفظ.', 'success');
      this.open.set(false);
      this.saved.emit();
    } catch (error: unknown) {
      const detail = error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.';
      this.wizard()?.applyServerError({ title: familyErrorCode(error), detail });
    } finally {
      this.busy.set(false);
    }
  }
}
