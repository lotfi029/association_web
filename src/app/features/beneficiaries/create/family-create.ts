import { HttpErrorResponse } from '@angular/common/http';
import { TERMS } from '@core/terms/terms';
import { Component, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { canOpen } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import type { CreateBeneficiaryCommand } from '@data/beneficiaries/models/beneficiary.model';
import { GENDER_LABELS, RELATION_LABELS } from '@data/beneficiaries/models/family-member.model';
import { AmsButton } from '@ui/button/button';
import { AmsFormWizard, AmsWizardStep, type WizardErrorTarget, type WizardErrors, type WizardStep } from '@ui/form-wizard/form-wizard';
import { firstValueFrom } from 'rxjs';
import { existingMember, familyErrorCode, validationMessages } from '../family-errors';
import type { FamilyPreset } from './family-quick-start';
import { FamilyInfoForm } from '../family/family-info-form';
import { useFamilyInfoLookups } from '../family/family-info-lookups';
import { emptyFamilyInfo, familyInfoErrors, toFamilyRequest, type FamilyInfoDraft } from '../family/family-info-model';
import { MemberForm, type NationalIdConflict } from '../members/member-form/member-form';
import {
  emptyMember,
  hasMemberErrors,
  memberErrors,
  repeatedNationalIdIndexes,
  toMemberInput,
  type MemberDraft,
  type MemberField,
  type MemberRules,
} from '../members/member-form/member-form-model';
import { useMemberLookups } from '../members/member-lookups';
import { locateNationalIdConflict } from '../members/nid-conflict';

/** The head plus up to 29 others — 30 persons in one request (the API accepts 30 others; the screen keeps the
 * family to 30, recorded in PROGRESS FAM-W1). */
export const MAX_OTHER_MEMBERS = 29;

const HEAD_RULES: MemberRules = { mode: 'add', head: true };
const MEMBER_RULES: MemberRules = { mode: 'add', head: false };

/** RD2 (A6 / M6, plan §5b.2): the register wizard's steps. «بقية الأفراد» is optional (kept - no feature removed). */
const STEPS: readonly WizardStep[] = [
  { key: 'address', title: 'العنوان' },
  { key: 'family', title: TERMS.householdData },
  { key: 'head', title: TERMS.head },
  { key: 'headData', title: TERMS.headData, optional: true },
  { key: 'members', title: `بقية ${TERMS.persons}`, optional: true },
  { key: 'review', title: 'المراجعة', review: true },
];

/** M7: a server error → its step and field. `head-nid` / `others-nid` are placed by `placeError` (which person). */
const ERROR_MAP: Readonly<Record<string, WizardErrorTarget>> = {
  'head-nid': { step: 'head', field: 'nationalId' },
  'others-nid': { step: 'members' },
  'Beneficiary.NationalIdInvalid': { step: 'head', field: 'nationalId' },
  'Beneficiary.IdNumberRequired': { step: 'head', field: 'nationalId' },
  'Beneficiary.IdentityFieldsRequired': { step: 'head' },
  'Family.GovernorateRequired': { step: 'address', field: 'governorateId' },
  'Family.AddressChainInvalid': { step: 'address', field: 'governorateId' },
  'Family.AddressInactive': { step: 'address', field: 'governorateId' },
  'Family.AddressNotFound': { step: 'address', field: 'governorateId' },
  'Beneficiary.CaseTypeNotFound': { step: 'family', field: 'caseTypeIds' },
  'Beneficiary.PriorityNotFound': { step: 'family', field: 'priorityId' },
  'Beneficiary.IncomeStatusNotFound': { step: 'family', field: 'incomeStatusId' },
  'Family.IncomeNegative': { step: 'family', field: 'monthlyIncome' },
};

/**
 * FC W1 (ERD rule 1, R12) «تسجيل مستفيد جديد»: ONE form — the family part, the head part (required, relation fixed;
 * the national id shows the derived date of birth, age and gender as you type) and the optional other people — and ONE
 * `POST /api/families {family, head, beneficiaries}`. Every value stays typed on an error; a national-id error is placed
 * under its own field.
 */
@Component({
  selector: 'app-family-create',
  imports: [AmsButton, AmsFormWizard, AmsWizardStep, FamilyInfoForm, MemberForm],
  templateUrl: './family-create.html',
  styleUrl: '../family-shared.scss',
})
export class FamilyCreate {
  protected readonly T = TERMS;
  private readonly api = inject(BeneficiariesApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);
  protected readonly memberLookups = useMemberLookups();
  private readonly infoLookups = useFamilyInfoLookups();
  private readonly wizard = viewChild<AmsFormWizard>('wz');

  protected readonly steps = STEPS;
  protected readonly errorMap = ERROR_MAP;

  readonly open = input(false);
  /** FW: the quick window's choices - filled in when the wizard opens. */
  readonly preset = input<FamilyPreset | null>(null);
  readonly closed = output<void>();
  readonly created = output<string>();

  protected readonly family = signal<FamilyInfoDraft>(emptyFamilyInfo());
  protected readonly head = signal<MemberDraft>(emptyMember(true));
  protected readonly members = signal<readonly MemberDraft[]>([]);
  protected readonly tried = signal(false);

  /** Server placement, keyed by person: −1 the head, 0.. the other members. */
  protected readonly serverErrors = signal<ReadonlyMap<number, Partial<Record<MemberField, string>>>>(new Map());
  protected readonly conflicts = signal<ReadonlyMap<number, NationalIdConflict>>(new Map());
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly headRules = HEAD_RULES;
  protected readonly memberRules = MEMBER_RULES;
  protected readonly maxMembers = MAX_OTHER_MEMBERS;
  protected readonly relationLabels = RELATION_LABELS;
  protected readonly genderLabels = GENDER_LABELS;

  /** Anything typed (asks «تجاهل التغييرات؟» before closing). */
  protected readonly dirty = computed(() => {
    const f = this.family();
    return !!(f.nameAr || f.governorateId || f.caseTypeIds.length || this.head().fullNameAr || this.head().nationalId || this.members().length);
  });

  protected readonly caseTypeText = computed(() => {
    const names = new Map((this.infoLookups.caseTypes.value() ?? []).map((c) => [c.id, c.nameAr]));
    return this.family().caseTypeIds.map((id) => names.get(id) ?? '—').join('، ') || '—';
  });
  protected readonly priorityText = computed(() => {
    const id = this.family().priorityId;
    return (id && (this.infoLookups.priorities.value() ?? []).find((p) => p.id === id)?.nameAr) || '—';
  });

  /** One step's field errors (the wizard marks it «ناقص»); turns the forms' inline messages on once a check failed. */
  protected readonly validate = (key: string): WizardErrors => {
    const family = familyInfoErrors(this.family(), true);
    let errs: Record<string, string> = {};
    if (key === 'address') errs = family.governorateId ? { governorateId: family.governorateId } : {};
    else if (key === 'family') errs = Object.fromEntries(Object.entries(family).filter(([k]) => k !== 'governorateId')) as Record<string, string>;
    else if (key === 'head') errs = memberErrors(this.head(), HEAD_RULES) as Record<string, string>;
    else if (key === 'members') {
      const bad = this.members().findIndex((m) => hasMemberErrors(m, MEMBER_RULES));
      errs = bad >= 0 ? { _: `أكمل بيانات الفرد ${bad + 1}.` } : {};
    }
    if (Object.keys(errs).length) this.tried.set(true);
    return errs;
  };

  constructor() {
    effect(() => {
      if (!this.open()) return;
      const preset = untracked(() => this.preset());
      if (preset) untracked(() => this.family.set({ ...emptyFamilyInfo(), nameAr: preset.nameAr, governorateId: preset.governorateId, caseTypeIds: preset.caseTypeIds }));
    });
  }

  protected reset(): void {
    this.family.set(emptyFamilyInfo());
    this.head.set(emptyMember(true));
    this.members.set([]);
    this.tried.set(false);
    this.clearServer();
  }

  private clearServer(): void {
    this.serverErrors.set(new Map());
    this.conflicts.set(new Map());
    this.error.set(null);
  }

  protected close(): void {
    this.reset();
    this.closed.emit();
  }

  private placeOn(code: string, detail: string): void {
    this.wizard()?.applyServerError({ title: code, detail });
  }

  protected serverFor(person: number): Partial<Record<MemberField, string>> {
    return this.serverErrors().get(person) ?? {};
  }

  protected conflictFor(person: number): NationalIdConflict | null {
    return this.conflicts().get(person) ?? null;
  }

  protected addMember(): void {
    if (this.members().length >= MAX_OTHER_MEMBERS) return;
    this.members.set([...this.members(), emptyMember()]);
  }

  protected removeMember(index: number): void {
    this.members.set(this.members().filter((_, i) => i !== index));
    // Placements are by index: drop them all rather than show one under the wrong row.
    this.clearServer();
  }

  protected setMember(index: number, draft: MemberDraft): void {
    this.members.set(this.members().map((m, i) => (i === index ? draft : m)));
  }

  protected memberName(d: MemberDraft): string {
    return d.fullNameAr.trim() || '—';
  }

  /** The wizard has checked every step; ONE request. */
  protected async save(): Promise<void> {    const canHealth = this.memberLookups.canHealth();
    const command: CreateBeneficiaryCommand = {
      family: toFamilyRequest(this.family()),
      head: toMemberInput(this.head(), HEAD_RULES, canHealth),
      beneficiaries: this.members().map((m) => toMemberInput(m, MEMBER_RULES, canHealth)),
    };
    this.busy.set(true);
    this.clearServer();
    try {
      const { id } = await firstValueFrom(this.api.create(command));
      this.reset();
      this.created.emit(id);
    } catch (error: unknown) {
      await this.placeError(error);
    } finally {
      this.busy.set(false);
    }
  }

  /** The server's Arabic sentence, under the field it is about when it is a national-id one. */
  private async placeError(error: unknown): Promise<void> {
    const message = error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.';
    const code = familyErrorCode(error);
    const people = [this.head(), ...this.members()];
    if (code === 'FamilyMember.NationalIdTaken') {
      const existing = existingMember(error);
      if (existing) {
        const { index, familyId } = await locateNationalIdConflict(this.api, people.map((p) => p.nationalId), existing);
        if (index >= 0) {
          const person = index - 1;
          const conflict: NationalIdConflict = {
            detail: message,
            familyNumber: existing.familyNumber,
            familyId,
            canOpen: canOpen('/beneficiaries', (p) => this.permissions.has(p)),
          };
          this.conflicts.set(new Map([[person, conflict]]));
          this.placeOn(person === -1 ? 'head-nid' : 'others-nid', message);
          return;
        }
      }
    }
    if (code === 'FamilyMember.NationalIdRepeated') {
      const repeated = repeatedNationalIdIndexes(people);
      if (repeated.length) {
        this.serverErrors.set(new Map(repeated.map((i) => [i - 1, { nationalId: message }])));
        this.placeOn(repeated[0] === 0 ? 'head-nid' : 'others-nid', message);
        return;
      }
    }
    if (code && ERROR_MAP[code]) {
      if (ERROR_MAP[code].field === 'nationalId') this.serverErrors.set(new Map([[-1, { nationalId: message }]]));
      this.placeOn(code, message);
      return;
    }
    const details = validationMessages(error);
    this.error.set(details.length ? details.join(' · ') : message);
    this.wizard()?.applyServerError({ detail: this.error() });
  }
}
