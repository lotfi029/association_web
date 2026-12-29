import { Component, computed, input, model } from '@angular/core';
import { AddressBlock, type AddressDraft } from '../case-data/address-block';
import { AmsCheckList, CheckListOption } from '@ui/check-list/check-list';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsLoadError } from '@ui/load-state/load-state';
import { useFamilyInfoLookups } from './family-info-lookups';
import { CASE_TYPES_MAX, CASE_TYPES_MIN, type FamilyInfoDraft, type FamilyInfoField, familyInfoErrors } from './family-info-model';

/** What the family already holds — an inactive lookup it holds stays pickable (marked), a new pick must be active (BS-A2). */
export interface FamilyInfoHeld {
  readonly caseTypeIds: readonly string[];
  readonly priorityId: string | null;
  readonly incomeStatusId: string | null;
}

const NOTHING_HELD: FamilyInfoHeld = { caseTypeIds: [], priorityId: null, incomeStatusId: null };

/**
 * FAM-W1. The family-level fields (FC A1: the social status is personal now - it is on the person form) — general information and income (plan O7), one form for create step 1, the
 * «البيانات العامة» edit and (W2) a split's new family. Reads the role-safe pickers (`Inventory.Beneficiaries.View`).
 */
@Component({
  selector: 'app-family-info-form',
  imports: [AddressBlock, AmsCheckList, AmsField, AmsLoadError],
  template: `
    @if (failed()) {
      <ams-load-error message="تعذّر تحميل النموذج." (retried)="retry()" />
    } @else if (!ready()) {
      <p class="muted">جارٍ التحميل…</p>
    } @else {
    <div class="formgrid" [attr.data-testid]="testId()">
      @if (part() === 'all' || part() === 'data') {
      <div>
        <ams-field label="اسم المستفيد" hint="يُكتب عادة باسم العائل" [value]="draft().nameAr" [error]="error('nameAr')" (valueChange)="set('nameAr', $event)" />
      </div>
      <ams-field label="الهاتف" [optional]="true" [value]="draft().phone" (valueChange)="set('phone', $event)" />
      }
      @if (part() !== 'address') {
      <ams-field label="الأولوية" kind="select" [optional]="true" [options]="priorityOptions()" [value]="draft().priorityId" (valueChange)="set('priorityId', $event ?? '')" />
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
        <ams-field label="عدد أفراد الأسرة المعلن" kind="number" [step]="1" [minValue]="0" [value]="draft().declaredHouseholdSize" [error]="error('declaredHouseholdSize')" (valueChange)="set('declaredHouseholdSize', $event)" />
      </div>
      }
      @if (part() === 'all' || part() === 'address') {
      <div class="span-all">
        <app-address-block [value]="address()" (valueChange)="setAddress($event)" [required]="requireGovernorate()" [showErrors]="showErrors()" [held]="heldAddress()" [heldNames]="heldAddressNames()" />
      </div>
      }
      @if (part() !== 'address') {
      <ams-field label="بنك الطعام" kind="select" [optional]="true" [options]="yesNoFoodBank" [value]="yesNo(draft().benefitsFromFoodBank)" (valueChange)="set('benefitsFromFoodBank', fromYesNo($event))" data-testid="family-foodbank" />
      <ams-field label="بطاقة التموين" kind="select" [optional]="true" [options]="yesNoRation" [value]="yesNo(draft().hasRationCard)" (valueChange)="set('hasRationCard', fromYesNo($event))" data-testid="family-rationcard" />
      <ams-field label="حالة الدخل" kind="select" [optional]="true" [options]="incomeOptions()" [value]="draft().incomeStatusId" (valueChange)="set('incomeStatusId', $event ?? '')" />
      <div>
        @if (incomeFromLines() !== null) {
          <!-- FC-FIX-2 (W-M5, D4): with income lines the monthly income is their total, never typed. -->
          <p class="muted" data-testid="family-monthly-income-lines">الدخل الشهري: {{ incomeFromLines() }} — محسوب من بنود الدخل</p>
        } @else {
          <ams-field label="الدخل الشهري (جنيه)" kind="number" [step]="0.01" [minValue]="0" [value]="draft().monthlyIncome" (valueChange)="set('monthlyIncome', $event)" />
        }
        @if (error('monthlyIncome'); as e) {
          <p class="inline-error">{{ e }}</p>
        }
      </div>
      <ams-field class="span-all" label="مصادر الدخل" [optional]="true" [value]="draft().incomeSources" (valueChange)="set('incomeSources', $event)" />
      <ams-field class="span-all" label="ملاحظات" kind="textarea" [optional]="true" [value]="draft().notes" (valueChange)="set('notes', $event)" />
      }
    </div>
    }
  `,
  styleUrl: '../family-shared.scss',
})
export class FamilyInfoForm {
  private readonly lookups = useFamilyInfoLookups();

  readonly draft = model.required<FamilyInfoDraft>();
  readonly held = input<FamilyInfoHeld>(NOTHING_HELD);
  readonly showErrors = input(false);
  /** FC-FIX-2 (W-M5): the family's income-lines total, already formatted, when it has any (null otherwise). */
  readonly incomeFromLines = input<string | null>(null);
  readonly testId = input('family-info-form');
  /** FC W2 (D6): registration requires the governorate; an edit does not. */
  readonly requireGovernorate = input(false);
  /** RD2 (A6 / M6): which part a wizard step shows - the address alone, everything but the address, or all of it. BRD: `more` = the
   * rest, where the name, the phone and the place have their own fields (the new family's page). */
  readonly part = input<'all' | 'address' | 'data' | 'more'>('all');
  /** FC W2: the address the family holds, and its names (an inactive held value stays shown). */
  readonly heldAddress = input<AddressDraft | null>(null);
  readonly heldAddressNames = input<{ readonly governorate?: string | null; readonly center?: string | null; readonly village?: string | null } | null>(null);

  protected readonly address = computed<AddressDraft>(() => {
    const d = this.draft();
    return { governorateId: d.governorateId, centerId: d.centerId, villageId: d.villageId, detail: d.address };
  });

  protected setAddress(a: AddressDraft): void {
    this.draft.set({ ...this.draft(), governorateId: a.governorateId, centerId: a.centerId, villageId: a.villageId, address: a.detail });
  }

  protected readonly yesNoFoodBank: readonly FieldOption[] = [{ value: 'yes', label: 'تستفيد' }, { value: 'no', label: 'لا تستفيد' }];
  protected readonly yesNoRation: readonly FieldOption[] = [{ value: 'yes', label: 'لديها' }, { value: 'no', label: 'ليس لديها' }];
  protected yesNo(v: boolean | null): string {
    return v === null ? '' : v ? 'yes' : 'no';
  }
  protected fromYesNo(v: string | null): boolean | null {
    return v === 'yes' ? true : v === 'no' ? false : null;
  }

  protected readonly caseTypesMin = CASE_TYPES_MIN;
  protected readonly caseTypesMax = CASE_TYPES_MAX;

  private readonly caseTypes = this.lookups.caseTypes;
  private readonly priorities = this.lookups.priorities;
  private readonly incomes = this.lookups.incomes;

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
  protected readonly ready = this.lookups.ready;
  protected readonly failed = this.lookups.failed;
  protected readonly retry = this.lookups.retry;

  private readonly errors = computed(() => (this.showErrors() ? familyInfoErrors(this.draft(), this.requireGovernorate()) : {}));

  protected error(field: FamilyInfoField): string | null {
    return this.errors()[field] ?? null;
  }

  protected set<K extends FamilyInfoField>(key: K, value: FamilyInfoDraft[K]): void {
    this.draft.set({ ...this.draft(), [key]: value });
  }
}
