import { Component, computed, inject, input, model } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { BeneficiaryLookupsApiService } from '@data/beneficiaries/beneficiary-lookups-api.service';
import { FamilyLookupsApiService } from '@data/beneficiaries/family-lookups-api.service';
import { AmsCheckList, CheckListOption } from '@ui/check-list/check-list';
import { AmsField, FieldOption } from '@ui/field/field';
import { CASE_TYPES_MAX, CASE_TYPES_MIN, type FamilyInfoDraft, type FamilyInfoField, familyInfoErrors } from './family-info-model';

/** What the family already holds — an inactive lookup it holds stays pickable (marked), a new pick must be active (BS-A2). */
export interface FamilyInfoHeld {
  readonly caseTypeIds: readonly string[];
  readonly priorityId: string | null;
  readonly incomeStatusId: string | null;
  readonly socialStatusId: string | null;
}

const NOTHING_HELD: FamilyInfoHeld = { caseTypeIds: [], priorityId: null, incomeStatusId: null, socialStatusId: null };

/**
 * FAM-W1. The family-level fields — general information and income (plan O7), one form for create step 1, the
 * «البيانات العامة» edit and (W2) a split's new family. Reads the role-safe pickers (`Inventory.Beneficiaries.View`).
 */
@Component({
  selector: 'app-family-info-form',
  imports: [AmsCheckList, AmsField],
  template: `
    @if (!ready()) {
      <p class="muted">جارٍ التحميل…</p>
    } @else {
    <div class="formgrid" [attr.data-testid]="testId()">
      <div>
        <ams-field label="اسم الأسرة" hint="يُكتب عادة باسم رب الأسرة" [value]="draft().fullNameAr" (valueChange)="set('fullNameAr', $any($event))" />
        @if (error('fullNameAr'); as e) {
          <p class="inline-error">{{ e }}</p>
        }
      </div>
      <ams-field label="الهاتف" [optional]="true" [value]="draft().phone" (valueChange)="set('phone', $any($event))" />
      <div>
        <ams-field label="الحالة الاجتماعية" kind="select" [options]="socialStatusOptions()" [value]="draft().socialStatusId" (valueChange)="set('socialStatusId', $any($event) ?? '')" />
        @if (error('socialStatusId'); as e) {
          <p class="inline-error">{{ e }}</p>
        }
      </div>
      <ams-field label="الأولوية" kind="select" [optional]="true" [options]="priorityOptions()" [value]="draft().priorityId" (valueChange)="set('priorityId', $any($event) ?? '')" />
      <div class="span-all">
        <ams-check-list
          label="نوع الحالة (من 1 إلى 10)"
          [options]="caseTypeOptions()"
          [min]="caseTypesMin"
          [max]="caseTypesMax"
          [showErrors]="showErrors()"
          [value]="draft().caseTypeIds"
          (valueChange)="set('caseTypeIds', $event)"
        />
      </div>
      <div>
        <ams-field label="عدد أفراد الأسرة المعلن" kind="number" [step]="1" [minValue]="0" [value]="draft().declaredHouseholdSize" (valueChange)="set('declaredHouseholdSize', $any($event))" />
        @if (error('declaredHouseholdSize'); as e) {
          <p class="inline-error">{{ e }}</p>
        }
      </div>
      <ams-field label="العنوان" [optional]="true" [value]="draft().address" (valueChange)="set('address', $any($event))" />
      <ams-field label="حالة الدخل" kind="select" [optional]="true" [options]="incomeOptions()" [value]="draft().incomeStatusId" (valueChange)="set('incomeStatusId', $any($event) ?? '')" />
      <div>
        <ams-field label="الدخل الشهري (جنيه)" kind="number" [step]="0.01" [minValue]="0" [value]="draft().monthlyIncome" (valueChange)="set('monthlyIncome', $any($event))" />
        @if (error('monthlyIncome'); as e) {
          <p class="inline-error">{{ e }}</p>
        }
      </div>
      <ams-field class="span-all" label="مصادر الدخل" [optional]="true" [value]="draft().incomeSources" (valueChange)="set('incomeSources', $any($event))" />
      <ams-field class="span-all" label="ملاحظات" kind="textarea" [optional]="true" [value]="draft().notes" (valueChange)="set('notes', $any($event))" />
    </div>
    }
  `,
  styleUrl: '../family-shared.scss',
})
export class FamilyInfoForm {
  private readonly lookupsApi = inject(BeneficiaryLookupsApiService);
  private readonly familyLookups = inject(FamilyLookupsApiService);

  readonly draft = model.required<FamilyInfoDraft>();
  readonly held = input<FamilyInfoHeld>(NOTHING_HELD);
  readonly showErrors = input(false);
  readonly testId = input('family-info-form');

  protected readonly caseTypesMin = CASE_TYPES_MIN;
  protected readonly caseTypesMax = CASE_TYPES_MAX;

  private readonly socialStatuses = rxResource({ stream: () => this.lookupsApi.socialStatusLookups(true) });
  private readonly caseTypes = rxResource({ stream: () => this.lookupsApi.caseTypeLookups(true) });
  private readonly priorities = rxResource({ stream: () => this.lookupsApi.priorityLookups(true) });
  private readonly incomes = rxResource({ stream: () => this.familyLookups.picker('income', true) });

  protected readonly socialStatusOptions = computed<readonly FieldOption[]>(() => {
    const held = this.held().socialStatusId;
    return (this.socialStatuses.value() ?? [])
      .filter((s) => s.isActive || s.id === held)
      .map((s) => ({ value: s.id, label: s.isActive ? s.nameAr : `${s.nameAr} (غير مفعّلة)` }));
  });
  protected readonly caseTypeOptions = computed<readonly CheckListOption[]>(() => {
    const held = new Set(this.held().caseTypeIds);
    return (this.caseTypes.value() ?? [])
      .filter((c) => c.isActive || held.has(c.id))
      .map((c) => ({ value: c.id, label: c.isActive ? c.nameAr : `${c.nameAr} (غير مفعّل)`, disabled: !c.isActive }));
  });
  protected readonly priorityOptions = computed<readonly FieldOption[]>(() => {
    const held = this.held().priorityId;
    return [...(this.priorities.value() ?? [])]
      .filter((p) => p.isActive || p.id === held)
      .sort((a, b) => a.rank - b.rank)
      .map((p) => ({ value: p.id, label: p.isActive ? p.nameAr : `${p.nameAr} (غير مفعّلة)` }));
  });
  protected readonly incomeOptions = computed<readonly FieldOption[]>(() => {
    const held = this.held().incomeStatusId;
    return (this.incomes.value() ?? [])
      .filter((i) => i.isActive || i.id === held)
      .map((i) => ({ value: i.id, label: i.isActive ? i.nameAr : `${i.nameAr} (غير مفعّلة)` }));
  });

  /** The form renders once its pickers are in, so a held value is never shown as «بدون» while they load. */
  protected readonly ready = computed(
    () => this.socialStatuses.hasValue() && this.caseTypes.hasValue() && this.priorities.hasValue() && this.incomes.hasValue(),
  );

  private readonly errors = computed(() => (this.showErrors() ? familyInfoErrors(this.draft()) : {}));

  protected error(field: FamilyInfoField): string | null {
    return this.errors()[field] ?? null;
  }

  protected set<K extends FamilyInfoField>(key: K, value: FamilyInfoDraft[K]): void {
    this.draft.set({ ...this.draft(), [key]: value });
  }
}
