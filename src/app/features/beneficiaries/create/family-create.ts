import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, input, output, signal } from '@angular/core';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { canOpen } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import type { CreateBeneficiaryCommand } from '@data/beneficiaries/models/beneficiary.model';
import { GENDER_LABELS, RELATION_LABELS } from '@data/beneficiaries/models/family-member.model';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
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

/** The head plus up to 29 others — 30 persons in one request (the API accepts 30 others; the screen keeps the
 * family to 30, recorded in PROGRESS FAM-W1). */
export const MAX_OTHER_MEMBERS = 29;

const HEAD_RULES: MemberRules = { mode: 'add', head: true };
const MEMBER_RULES: MemberRules = { mode: 'add', head: false };

/**
 * FC W1 (ERD rule 1, R12) «تسجيل مستفيد جديد»: ONE form — the family part, the head part (required, relation fixed;
 * the national id shows the derived date of birth, age and gender as you type) and the optional other people — and ONE
 * `POST /api/families {family, head, beneficiaries}`. Every value stays typed on an error; a national-id error is placed
 * under its own field.
 */
@Component({
  selector: 'app-family-create',
  imports: [AmsButton, AmsDrawer, FamilyInfoForm, MemberForm],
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

  protected serverFor(person: number): Partial<Record<MemberField, string>> {
    return this.serverErrors().get(person) ?? {};
  }

  protected conflictFor(person: number): NationalIdConflict | null {
    return this.conflicts().get(person) ?? null;
  }

  private valid(): boolean {
    return Object.keys(familyInfoErrors(this.family(), true)).length === 0
      && !hasMemberErrors(this.head(), HEAD_RULES)
      && this.members().every((m) => !hasMemberErrors(m, MEMBER_RULES));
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
    this.tried.set(true);
    if (!this.valid()) return;
    const canHealth = this.memberLookups.canHealth();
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
          return;
        }
      }
    }
    if (code === 'FamilyMember.NationalIdRepeated') {
      const repeated = repeatedNationalIdIndexes(people);
      if (repeated.length) {
        this.serverErrors.set(new Map(repeated.map((i) => [i - 1, { nationalId: message }])));
        return;
      }
    }
    const details = validationMessages(error);
    this.error.set(details.length ? details.join(' · ') : message);
  }
}
