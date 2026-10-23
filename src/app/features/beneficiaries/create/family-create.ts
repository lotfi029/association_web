import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { canOpen } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import type { CreateBeneficiaryCommand } from '@data/beneficiaries/models/beneficiary.model';
import { GENDER_LABELS, RELATION_LABELS } from '@data/beneficiaries/models/family-member.model';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsStepper, type StepperStep } from '@ui/stepper/stepper';
import { firstValueFrom } from 'rxjs';
import { existingMember, familyErrorCode, validationMessages } from '../family-errors';
import { FamilyInfoForm } from '../family/family-info-form';
import { emptyFamilyInfo, familyInfoErrors, toFamilyRequest, type FamilyInfoDraft } from '../family/family-info-model';
import { MemberForm, type NationalIdConflict } from '../members/member-form/member-form';
import {
  emptyMember,
  hasMemberErrors,
  repeatedNationalIdIndexes,
  toMemberInput,
  type MemberDraft,
  type MemberField,
  type MemberRules,
} from '../members/member-form/member-form-model';
import { useMemberLookups } from '../members/member-lookups';
import { locateNationalIdConflict } from '../members/nid-conflict';

const STEP_LABELS = ['بيانات الأسرة', 'رب الأسرة', 'أفراد الأسرة', 'مراجعة وحفظ'] as const;
/** The head plus up to 29 others — 30 persons in one request (the API accepts 30 others; the screen keeps the
 * family to 30, recorded in PROGRESS FAM-W1). */
export const MAX_OTHER_MEMBERS = 29;

const HEAD_RULES: MemberRules = { mode: 'add', head: true };
const MEMBER_RULES: MemberRules = { mode: 'add', head: false };

/**
 * FAM-W1 (plan §7) «تسجيل أسرة»: a 3-step stepper — the family and its income, the head (required, relation fixed),
 * the other members (optional rows) — then a review and one `POST /api/beneficiaries`. Every value stays typed on an
 * error; a national-id error is placed under its own field and the stepper returns to that step.
 */
@Component({
  selector: 'app-family-create',
  imports: [AmsButton, AmsDrawer, AmsStepper, FamilyInfoForm, MemberForm],
  templateUrl: './family-create.html',
  styleUrl: '../family-shared.scss',
  host: { style: '--drawer-w: 880px' },
})
export class FamilyCreate {
  private readonly api = inject(BeneficiariesApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);
  protected readonly memberLookups = useMemberLookups();

  readonly open = input(false);
  readonly closed = output<void>();
  readonly created = output<string>();

  protected readonly step = signal(0);
  protected readonly steps = computed<readonly StepperStep[]>(() =>
    STEP_LABELS.map((label, i) => ({ label, state: i < this.step() ? 'done' : i === this.step() ? 'current' : 'todo' })),
  );

  protected readonly family = signal<FamilyInfoDraft>(emptyFamilyInfo());
  protected readonly head = signal<MemberDraft>(emptyMember(true));
  protected readonly members = signal<readonly MemberDraft[]>([]);
  protected readonly tried = signal<ReadonlySet<number>>(new Set());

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

  protected reset(): void {
    this.step.set(0);
    this.family.set(emptyFamilyInfo());
    this.head.set(emptyMember(true));
    this.members.set([]);
    this.tried.set(new Set());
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

  protected triedStep(step: number): boolean {
    return this.tried().has(step);
  }

  protected serverFor(person: number): Partial<Record<MemberField, string>> {
    return this.serverErrors().get(person) ?? {};
  }

  protected conflictFor(person: number): NationalIdConflict | null {
    return this.conflicts().get(person) ?? null;
  }

  protected stepValid(step: number): boolean {
    if (step === 0) return Object.keys(familyInfoErrors(this.family())).length === 0;
    if (step === 1) return !hasMemberErrors(this.head(), HEAD_RULES);
    if (step === 2) return this.members().every((m) => !hasMemberErrors(m, MEMBER_RULES));
    return true;
  }

  protected next(): void {
    const s = this.step();
    this.tried.set(new Set([...this.tried(), s]));
    if (!this.stepValid(s)) return;
    this.step.set(Math.min(s + 1, STEP_LABELS.length - 1));
  }

  protected back(): void {
    this.step.set(Math.max(0, this.step() - 1));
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

  protected async save(): Promise<void> {
    for (const s of [0, 1, 2]) {
      if (!this.stepValid(s)) {
        this.tried.set(new Set([...this.tried(), s]));
        this.step.set(s);
        return;
      }
    }
    const canHealth = this.memberLookups.canHealth();
    const command: CreateBeneficiaryCommand = {
      ...toFamilyRequest(this.family()),
      head: toMemberInput(this.head(), HEAD_RULES, canHealth),
      members: this.members().map((m) => toMemberInput(m, MEMBER_RULES, canHealth)),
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

  /** The server's Arabic sentence, under the field it is about when it is a national-id one; the step follows it. */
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
          this.step.set(person < 0 ? 1 : 2);
          return;
        }
      }
    }
    if (code === 'FamilyMember.NationalIdRepeated') {
      const repeated = repeatedNationalIdIndexes(people);
      if (repeated.length) {
        this.serverErrors.set(new Map(repeated.map((i) => [i - 1, { nationalId: message }])));
        this.step.set(repeated[0] === 0 ? 1 : 2);
        return;
      }
    }
    const details = validationMessages(error);
    this.error.set(details.length ? details.join(' · ') : message);
  }
}
